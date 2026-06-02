require('dotenv').config();
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');

const app = express();
const PORT = process.env.PORT || 3000;

// Configuração do Express
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Garantir que a pasta uploads/ existe
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Configuração do Pool de Conexões do MySQL
const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'pdf_pipeline'
};

const pool = mysql.createPool(dbConfig);

// Configuração do Multer para salvamento dos PDFs
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const extension = path.extname(file.originalname);
    cb(null, `${timestamp}${extension}`);
  }
});

const upload = multer({
  storage: storage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Apenas arquivos PDF são permitidos.'));
    }
  }
});

// Função utilitária para converter data brasileira (DD/MM/AAAA) para MySQL (AAAA-MM-DD)
function formatarDataParaMysql(dataStr) {
  if (!dataStr) return null;
  const parts = dataStr.trim().split('/');
  if (parts.length === 3) {
    const [dia, mes, ano] = parts;
    return `${ano}-${mes}-${dia}`;
  }
  return null;
}

// Rota POST /api/upload
app.post('/api/upload', upload.single('pdfDocument'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Nenhum arquivo enviado.' });
  }

  const filePath = req.file.path;
  const originalName = req.file.originalname;

  try {
    // Ler o arquivo do disco assincronamente
    const dataBuffer = await fs.promises.readFile(filePath);

    // Extrair o texto do PDF (convertendo para Uint8Array para evitar bug de pooling do Node)
    const data = await pdfParse(new Uint8Array(dataBuffer));
    const text = data.text;

    // Definição das Regex fornecidas pelo usuário
    const cnpjRegex = /CNPJ:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}\-\d{2})/i;
    const emailRegex = /E-mail:\s*([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6})/i;
    const emissaoRegex = /Data de Emissao:\s*(\d{2}\/\d{2}\/\d{4})/i;
    const vencimentoRegex = /Data de Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/i;
    const valorRegex = /R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+(?:\.\d{2})?)/i;

    // Executar as buscas de metadados
    const cnpjMatch = text.match(cnpjRegex);
    const emailMatch = text.match(emailRegex);
    const emissaoMatch = text.match(emissaoRegex);
    const vencimentoMatch = text.match(vencimentoRegex);

    // Extração do Valor Total usando a regex exata fornecida
    // Procuramos primeiro por uma linha que contenha 'total' ou 'valor total' para extrair o valor correto,
    // caso contrário o regex pegaria a primeira ocorrência de R$ que encontrar no texto.
    let valorMatch = null;
    const lines = text.split('\n');
    const totalLine = lines.find(line => line.toLowerCase().includes('total'));
    if (totalLine) {
      valorMatch = totalLine.match(valorRegex);
    }
    if (!valorMatch) {
      // Fallback para buscar em todo o texto se não achar linha com 'total'
      valorMatch = text.match(valorRegex);
    }

    // Extração e tratamento de cada campo
    const cnpj = cnpjMatch ? cnpjMatch[1].trim() : null;
    const email = emailMatch ? emailMatch[1].trim().toLowerCase() : null;
    const dataEmissaoRaw = emissaoMatch ? emissaoMatch[1].trim() : null;
    const dataVencimentoRaw = vencimentoMatch ? vencimentoMatch[1].trim() : null;
    const valorRaw = valorMatch ? valorMatch[1].trim() : null;

    // Formatar datas para o MySQL
    const dataEmissao = formatarDataParaMysql(dataEmissaoRaw);
    const dataVencimento = formatarDataParaMysql(dataVencimentoRaw);

    // Formatar valor total para Float
    let valorExtraido = null;
    if (valorRaw) {
      // Limpar a string do valor total substituindo pontos de milhar por nada e vírgula por ponto decimal
      let valorLimpo = valorRaw;
      if (valorLimpo.includes(',')) {
        valorLimpo = valorLimpo.replace(/\./g, '').replace(',', '.');
      }
      valorExtraido = parseFloat(valorLimpo);
      if (isNaN(valorExtraido)) {
        valorExtraido = null;
      }
    }

    // Inserir dados no banco de dados MySQL
    const query = `
      INSERT INTO documentos (nome_arquivo, cnpj, email_cliente, data_emissao, data_vencimento, valor_extraido)
      VALUES (?, ?, ?, ?, ?, ?)
    `;
    const values = [originalName, cnpj, email, dataEmissao, dataVencimento, valorExtraido];
    
    const [result] = await pool.query(query, values);

    // Retornar resposta de sucesso
    return res.status(201).json({
      message: 'Arquivo processado e salvo com sucesso!',
      documento: {
        id: result.insertId,
        nome_arquivo: originalName,
        cnpj,
        email_cliente: email,
        data_emissao: dataEmissaoRaw,
        data_vencimento: dataVencimentoRaw,
        valor_extraido: valorExtraido
      }
    });

  } catch (error) {
    console.error('Erro ao processar PDF:', error);
    return res.status(500).json({ error: 'Erro interno ao processar o arquivo PDF.' });
  } finally {
    // Garantir a exclusão do arquivo temporário do disco de forma assíncrona
    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch (err) {
      console.error('Erro ao deletar arquivo temporário:', err);
    }
  }
});

// Rota GET /api/documentos
app.get('/api/documentos', async (req, res) => {
  try {
    const query = 'SELECT * FROM documentos ORDER BY id DESC';
    const [rows] = await pool.query(query);
    return res.json(rows);
  } catch (error) {
    console.error('Erro ao buscar documentos:', error);
    return res.status(500).json({ error: 'Erro ao buscar histórico de documentos do banco de dados.' });
  }
});

// Iniciar o Servidor
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
