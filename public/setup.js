const form = document.getElementById('setupForm');
const input = document.getElementById('keyInput');
const message = document.getElementById('setupMessage');
const saveButton = document.getElementById('saveKeyButton');
const toggleButton = document.getElementById('toggleKey');

function show(text, tone = '') {
  message.textContent = text;
  message.dataset.tone = tone;
}

toggleButton.addEventListener('click', () => {
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  toggleButton.textContent = showing ? '显示' : '隐藏';
});

async function loadStatus() {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    const config = await response.json();
    if (config.configured) {
      input.disabled = true;
      saveButton.disabled = true;
      toggleButton.disabled = true;
      show(`服务端已经配置好 API Key（模型：${config.model}），可以直接返回问答页面使用。`, 'ok');
    }
  } catch {
    show('没有连上本机服务，请确认 qa-assistant 仍在运行。', 'error');
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (saveButton.disabled) return;

  const key = input.value.trim();
  if (!key) {
    show('请先粘贴你的 DeepSeek API Key。', 'error');
    input.focus();
    return;
  }

  saveButton.disabled = true;
  show('正在保存…');

  try {
    const response = await fetch('/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      show(data.error || '保存失败，请稍后再试。', 'error');
      saveButton.disabled = false;
      return;
    }
    input.value = '';
    input.disabled = true;
    toggleButton.disabled = true;
    show('已保存。现在可以返回问答页面刷新并开始提问。', 'ok');
    saveButton.textContent = '已保存';
  } catch {
    show('无法连接本机服务，请确认服务仍在运行。', 'error');
    saveButton.disabled = false;
  }
});

loadStatus();
