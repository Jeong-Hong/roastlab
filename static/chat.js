// ============================================
// AI Chat Assistant
// ============================================
let chatHistory = [];
let chatOpen = false;

function toggleChat() {
  const panel = document.getElementById('chatPanel');
  const btn = document.getElementById('chatFloatBtn');
  chatOpen = !chatOpen;
  panel.classList.toggle('open', chatOpen);
  btn.classList.toggle('active', chatOpen);
  if (chatOpen) {
    document.getElementById('chatInput').focus();
    // Render welcome if empty
    const body = document.getElementById('chatMessages');
    if (body.children.length === 0) {
      appendMessage('assistant', '안녕하세요! 로스트랩 AI 어시스턴트입니다.\n블렌딩 원가, 생두 단가, 배합비, 재고 등을 질문해보세요.\n\n예시:\n• "다크댄디 원가 알려줘"\n• "에티오피아 단가 얼마야?"\n• "아메랑 다크 원가 비교해줘"\n\n⚠️ 배합비 변경 시뮬레이션 등 복잡한 계산은\nR&D 시뮬레이션 탭을 이용해주세요.\nAI 계산은 부정확할 수 있습니다.');
    }
  }
}

function appendMessage(role, text) {
  const body = document.getElementById('chatMessages');
  const div = document.createElement('div');
  div.className = `chat-msg chat-msg-${role}`;

  let html;
  if (role === 'assistant' && typeof marked !== 'undefined') {
    // Render markdown for assistant messages (tables, bold, code, etc.)
    html = marked.parse(text);
  } else {
    // Plain text for user messages - just escape and add line breaks
    html = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  }

  div.innerHTML = `<div class="chat-bubble chat-bubble-${role}">${html}</div>`;
  body.appendChild(div);
  body.scrollTop = body.scrollHeight;
}

async function sendChat() {
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;

  input.value = '';
  appendMessage('user', msg);
  chatHistory.push({ role: 'user', content: msg });

  // Show typing indicator
  const body = document.getElementById('chatMessages');
  const typing = document.createElement('div');
  typing.className = 'chat-msg chat-msg-assistant';
  typing.id = 'chatTyping';
  typing.innerHTML = '<div class="chat-bubble chat-bubble-assistant chat-typing"><span></span><span></span><span></span></div>';
  body.appendChild(typing);
  body.scrollTop = body.scrollHeight;

  try {
    const res = await fetch('/api/chat/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getToken() },
      body: JSON.stringify({
        message: msg,
        history: chatHistory.slice(-10),
      }),
    });
    const data = await res.json();
    const reply = data.reply || '응답을 받을 수 없습니다.';

    // Remove typing indicator
    document.getElementById('chatTyping')?.remove();

    appendMessage('assistant', reply);
    chatHistory.push({ role: 'assistant', content: reply });
  } catch (e) {
    document.getElementById('chatTyping')?.remove();
    appendMessage('assistant', '⚠️ 통신 오류가 발생했습니다. 잠시 후 다시 시도해주세요.');
  }
}

function handleChatKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendChat();
  }
}

function clearChat() {
  chatHistory = [];
  document.getElementById('chatMessages').innerHTML = '';
  appendMessage('assistant', '대화가 초기화되었습니다. 새로운 질문을 해보세요!');
}
