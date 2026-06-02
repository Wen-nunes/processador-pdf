document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const uploadForm = document.getElementById('uploadForm');
  const fileInput = document.getElementById('pdfDocument');
  const dropzone = document.getElementById('dropzone');
  const filePreview = document.getElementById('filePreview');
  const fileNameSpan = document.getElementById('fileName');
  const removeFileBtn = document.getElementById('removeFileBtn');
  const btnSubmit = document.getElementById('btnSubmit');
  const btnSpinner = document.getElementById('btnSpinner');
  const btnText = document.getElementById('btnText');
  const notification = document.getElementById('notification');
  const tableBody = document.getElementById('tableBody');
  const refreshBtn = document.getElementById('refreshBtn');

  // Status flags
  let selectedFile = null;

  // Initialize page
  fetchDocuments();

  // Drag & Drop event listeners
  ['dragenter', 'dragover'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    }, false);
  });

  dropzone.addEventListener('drop', (e) => {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length > 0 && files[0].type === 'application/pdf') {
      handleFileSelect(files[0]);
    } else {
      showNotification('Apenas arquivos PDF são aceitos.', 'error');
    }
  });

  // File Input Change
  fileInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      handleFileSelect(e.target.files[0]);
    }
  });

  // Remove File Selection
  removeFileBtn.addEventListener('click', () => {
    resetFileInput();
  });

  // Refresh Button Click
  refreshBtn.addEventListener('click', () => {
    fetchDocuments();
  });

  // Handle Form Submit
  uploadForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedFile) return;

    // Set Loading State
    setSubmitLoading(true);
    showNotification(null); // Hide notifications

    const formData = new FormData();
    formData.append('pdfDocument', selectedFile);

    try {
      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      const data = await response.json();

      if (response.ok) {
        showNotification(data.message || 'Arquivo processado com sucesso!', 'success');
        resetFileInput();
        fetchDocuments(); // Refresh Table
      } else {
        showNotification(data.error || 'Erro ao processar arquivo.', 'error');
      }
    } catch (error) {
      console.error('Erro no upload:', error);
      showNotification('Falha de conexão com o servidor.', 'error');
    } finally {
      setSubmitLoading(false);
    }
  });

  // Helper Functions
  function handleFileSelect(file) {
    selectedFile = file;
    fileNameSpan.textContent = file.name;
    filePreview.style.display = 'flex';
    btnSubmit.disabled = false;
  }

  function resetFileInput() {
    selectedFile = null;
    fileInput.value = '';
    filePreview.style.display = 'none';
    btnSubmit.disabled = true;
  }

  function setSubmitLoading(isLoading) {
    if (isLoading) {
      btnSubmit.disabled = true;
      btnSpinner.style.display = 'inline-block';
      btnText.textContent = 'Processando...';
    } else {
      btnSubmit.disabled = false;
      btnSpinner.style.display = 'none';
      btnText.textContent = 'Processar Documento';
    }
  }

  function showNotification(message, type = 'success') {
    if (!message) {
      notification.style.display = 'none';
      return;
    }
    notification.textContent = message;
    notification.className = `notification ${type}`;
    notification.style.display = 'flex';
  }

  // Formatters
  function formatarDataExibicao(dataStr) {
    if (!dataStr) return '<span class="badge badge-na">N/A</span>';
    // Handle ISO date format from DB serialization
    const cleanStr = dataStr.split('T')[0];
    const parts = cleanStr.split('-');
    if (parts.length === 3) {
      const [ano, mes, dia] = parts;
      return `${dia}/${mes}/${ano}`;
    }
    return dataStr;
  }

  function formatarTimestampExibicao(timestampStr) {
    if (!timestampStr) return '<span class="badge badge-na">N/A</span>';
    const date = new Date(timestampStr);
    if (isNaN(date.getTime())) return timestampStr;
    
    // Manual format to guarantee DD/MM/AAAA HH:MM:SS format
    const dia = String(date.getDate()).padStart(2, '0');
    const mes = String(date.getMonth() + 1).padStart(2, '0');
    const ano = date.getFullYear();
    const horas = String(date.getHours()).padStart(2, '0');
    const minutos = String(date.getMinutes()).padStart(2, '0');
    const segundos = String(date.getSeconds()).padStart(2, '0');
    
    return `${dia}/${mes}/${ano} ${horas}:${minutos}:${segundos}`;
  }

  function formatarMoeda(valor) {
    if (valor === null || valor === undefined) return '<span class="badge badge-na">N/A</span>';
    const valFloat = parseFloat(valor);
    if (isNaN(valFloat)) return '<span class="badge badge-na">N/A</span>';
    
    // Formatting as R$ XX,XX
    return `<span class="badge badge-value">${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valFloat)}</span>`;
  }

  function formatarCnpj(cnpj) {
    if (!cnpj) return '<span class="badge badge-na">N/A</span>';
    return `<span class="badge badge-cnpj">${cnpj}</span>`;
  }

  function formatarEmail(email) {
    if (!email) return '<span class="badge badge-na">N/A</span>';
    return email;
  }

  // Fetch Documents List from DB
  async function fetchDocuments() {
    try {
      const response = await fetch('/api/documentos');
      if (!response.ok) {
        throw new Error('Erro ao carregar dados do servidor.');
      }
      const data = await response.json();
      renderTable(data);
    } catch (error) {
      console.error(error);
      tableBody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align: center; color: var(--error); padding: 2rem;">
            Erro ao carregar o histórico de documentos. Verifique a conexão com o servidor.
          </td>
        </tr>
      `;
    }
  }

  // Render Table DOM
  function renderTable(documents) {
    if (documents.length === 0) {
      tableBody.innerHTML = `
        <tr>
          <td colspan="8">
            <div class="empty-state">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586a1 1 0 0 1 .707.293l5.414 5.414a1 1 0 0 1 .293.707V19a2 2 0 0 1-2 2z" />
              </svg>
              <p>Nenhum documento carregado ainda.</p>
            </div>
          </td>
        </tr>
      `;
      return;
    }

    tableBody.innerHTML = '';
    documents.forEach((doc) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${doc.id}</td>
        <td class="file-name" title="${doc.nome_arquivo}">${doc.nome_arquivo}</td>
        <td>${formatarCnpj(doc.cnpj)}</td>
        <td>${formatarEmail(doc.email_cliente)}</td>
        <td>${formatarDataExibicao(doc.data_emissao)}</td>
        <td>${formatarDataExibicao(doc.data_vencimento)}</td>
        <td>${formatarMoeda(doc.valor_extraido)}</td>
        <td style="color: var(--text-muted); font-size: 0.8rem;">${formatarTimestampExibicao(doc.data_upload)}</td>
      `;
      tableBody.appendChild(tr);
    });
  }
});
