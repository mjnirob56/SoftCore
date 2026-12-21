const login = document.getElementById('login');
const error = document.getElementById('error');
const results = document.getElementById('results');
const hint = document.getElementById('hint');

const chatBox = document.getElementById('chatControls');
const chatStatus = document.getElementById('chatStatus');
const chatToggle = document.getElementById('chatToggle');

let chatbotEnabled = false;
let providerConfigured = false;

login.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.textContent = '';

  const submitButton = login.querySelector('button');
  submitButton.disabled = true;

  try {
    const response = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        password: document.getElementById('password').value
      })
    });

    const data = await response.json();

    if (!response.ok) {
      error.textContent = data.error || 'Sign in failed.';
      return;
    }

    login.style.display = 'none';
    hint.textContent = 'Latest project inquiries';

    await Promise.all([load(), loadChatControls()]);
  } catch (err) {
    error.textContent = 'Connection error. Please try again.';
  } finally {
    submitButton.disabled = false;
  }
});

async function load() {
  try {
    const response = await fetch('/api/admin/inquiries', {
      credentials: 'same-origin'
    });
    const data = await response.json();

    if (!response.ok) {
      error.textContent = data.error || 'Could not load inquiries.';
      return;
    }

    if (!Array.isArray(data.inquiries) || data.inquiries.length === 0) {
      results.innerHTML = '<p>No inquiries yet.</p>';
      return;
    }

    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));

    const statuses = ['New', 'Contacted', 'In progress', 'Completed', 'Declined'];

    results.innerHTML =
      '<table class="admin-table"><thead><tr>' +
      '<th>Client / project</th><th>Details</th><th>Status</th>' +
      '</tr></thead><tbody>' +
      data.inquiries.map(item => `
        <tr>
          <td>
            <b>${esc(item.name)}</b><br>
            <a href="mailto:${esc(item.email)}">${esc(item.email)}</a><br>
            ${esc(item.phone)}<br>
            <small>${esc(item.created_at ? new Date(item.created_at).toLocaleString() : '')}</small>
          </td>
          <td>
            <b>${esc(item.service)}</b><br>
            Budget: ${esc(item.budget || '—')} · Timeline: ${esc(item.timeline || '—')}
            <p>${esc(item.details)}</p>
          </td>
          <td>
            <select data-id="${esc(item.id)}">
              ${statuses.map(status =>
                `<option value="${esc(status)}" ${status === item.status ? 'selected' : ''}>${esc(status)}</option>`
              ).join('')}
            </select>
          </td>
        </tr>
      `).join('') +
      '</tbody></table>';

    results.querySelectorAll('select[data-id]').forEach(select => {
      select.addEventListener('change', async () => {
        select.disabled = true;
        try {
          const updateResponse = await fetch(
            '/api/admin/inquiries/' + encodeURIComponent(select.dataset.id),
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ status: select.value })
            }
          );
          const updateData = await updateResponse.json().catch(() => ({}));
          if (!updateResponse.ok) {
            error.textContent = updateData.error || 'Could not update status.';
          } else {
            error.textContent = '';
          }
        } catch (err) {
          error.textContent = 'Connection error while updating status.';
        } finally {
          select.disabled = false;
        }
      });
    });
  } catch (err) {
    error.textContent = 'Could not connect to the inquiry server.';
  }
}

async function loadChatControls() {
  if (!chatBox) return;

  try {
    const response = await fetch('/api/admin/chatbot', {
      credentials: 'same-origin'
    });
    const data = await response.json();

    if (!response.ok) {
      chatStatus.textContent = data.error || 'Could not load chatbot settings.';
      return;
    }

    chatbotEnabled = !!data.enabled;
    providerConfigured = !!data.providerConfigured;
    chatBox.hidden = false;
    updateChatUI();
  } catch (err) {
    chatStatus.textContent = 'Could not connect to chatbot settings.';
  }
}

function updateChatUI() {
  chatStatus.textContent =
    'Visitor chat is ' + (chatbotEnabled ? 'enabled' : 'disabled') + '. ' +
    (providerConfigured
      ? 'Gemini API key is configured.'
      : 'No Gemini key configured: basic built-in replies will be used.');

  chatToggle.textContent = chatbotEnabled
    ? 'Disable visitor chatbot'
    : 'Enable visitor chatbot';
}

chatToggle.addEventListener('click', async () => {
  chatToggle.disabled = true;

  try {
    const response = await fetch('/api/admin/chatbot', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ enabled: !chatbotEnabled })
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Could not update chatbot setting.');
    }

    chatbotEnabled = !!data.enabled;
    updateChatUI();
  } catch (err) {
    chatStatus.textContent = err.message || 'Could not update chatbot setting.';
  } finally {
    chatToggle.disabled = false;
  }
});
