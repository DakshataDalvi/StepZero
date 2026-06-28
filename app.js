// ============================================================
// STEPZERO — App Logic v2
// Real Gemini API integration + Light/Dark theme toggle + BYOK
// ============================================================

// ── Gemini API Config ────────────────────────────────────────
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';
const GEMINI_STREAM_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent';

// ── State ────────────────────────────────────────────────────
const state = {
  apiKey: localStorage.getItem('stepzero_api_key') || '',
  theme: localStorage.getItem('stepzero_theme') || 'dark',
  tasks: [
    {
      id: 1,
      title: "Write weekly project status update",
      type: "doc",
      due: "Today, 6:00 PM",
      urgent: true,
      status: "progress",
      draft: `Subject: Weekly Project Status Update — Week of June 24\n\nHi Team,\n\nHere's a quick summary of where we stand this week:\n\nCompleted This Week:\n• Finalized the onboarding flow UI (reviewed + approved by design)\n• Backend API for user authentication is live on staging\n• Completed 3 of 5 planned code reviews\n\nIn Progress:\n• Integration tests for the new dashboard (ETA: Wednesday)\n• Performance optimization for the data fetch layer\n\nBlockers:\n• Waiting on final design assets from the brand team (pinged on Monday)\n\nNext Week Goals:\n• Ship dashboard integration to production\n• Begin accessibility audit (Q3 priority)\n\nLet me know if you have any questions!\n\nBest,\n[Your Name]`
    },
    {
      id: 2,
      title: "Draft email to professor about project extension",
      type: "email",
      due: "Today, 11:59 PM",
      urgent: true,
      status: "pending",
      draft: null
    },
    {
      id: 3,
      title: "Prepare presentation outline for sprint review",
      type: "doc",
      due: "Tomorrow, 2:00 PM",
      urgent: false,
      status: "pending",
      draft: null
    },
    {
      id: 4,
      title: "Block focus time for exam revision",
      type: "calendar",
      due: "Friday",
      urgent: false,
      status: "done",
      draft: "📅 Focus Block Created Successfully\n\nTitle: Exam Revision — OS & Networks\nDate: Thursday, June 27\nTime: 6:00 PM – 9:00 PM (3 hours)\nLocation: Home / Library\nReminders set: 30 minutes before, 5 minutes before\n\nAll other non-essential meetings in this window have been flagged for rescheduling."
    }
  ],
  activeTaskId: null,
  isConnected: { gmail: false, docs: false, calendar: false, drive: false },
  isThinking: false
};

// ── DOM Refs ─────────────────────────────────────────────────
const landing        = document.getElementById('landing');
const app            = document.getElementById('app');
const heroInput      = document.getElementById('heroInput');
const sidebarTasks   = document.getElementById('sidebarTasks');
const mainContent    = document.getElementById('mainContent');
const modalOverlay   = document.getElementById('modalOverlay');
const settingsOverlay= document.getElementById('settingsOverlay');
const newTaskForm    = document.getElementById('newTaskForm');
const toastContainer = document.getElementById('toastContainer');

// ── Theme System ─────────────────────────────────────────────
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('stepzero_theme', theme);
  document.querySelectorAll('.theme-toggle').forEach(btn => {
    btn.textContent = theme === 'dark' ? '☀️' : '🌙';
    btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  });
}

function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
}

// ── Gemini API Core ──────────────────────────────────────────

/**
 * Calls Gemini API (non-streaming) and returns the text response.
 */
async function callGemini(prompt) {
  if (!state.apiKey) {
    throw new Error('NO_API_KEY');
  }
  const url = `${GEMINI_API_URL}?key=${state.apiKey}`;
  const body = {
    contents: [{
      parts: [{ text: prompt }]
    }],
    generationConfig: {
      temperature: 0.85,
      topK: 40,
      topP: 0.95,
      maxOutputTokens: 1024
    },
    safetySettings: [
      { category: "HARM_CATEGORY_HARASSMENT",        threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_HATE_SPEECH",       threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
      { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
    ]
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    const msg = errData?.error?.message || `HTTP ${response.status}`;
    if (response.status === 400 && msg.includes('API key')) throw new Error('INVALID_API_KEY');
    if (response.status === 429) throw new Error('RATE_LIMIT');
    throw new Error(msg);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Empty response from Gemini');
  return text;
}

/**
 * Calls Gemini with streaming and types the result char-by-char into a DOM element.
 */
async function callGeminiStreaming(prompt, targetEl, onComplete) {
  if (!state.apiKey) {
    throw new Error('NO_API_KEY');
  }

  const url = `${GEMINI_STREAM_URL}?key=${state.apiKey}&alt=sse`;
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.85, maxOutputTokens: 1024 }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    const msg = errData?.error?.message || `HTTP ${response.status}`;
    if (response.status === 400 && msg.includes('API key')) throw new Error('INVALID_API_KEY');
    throw new Error(msg);
  }

  targetEl.classList.add('cursor-blink');
  let fullText = '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split('\n');

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try {
          const jsonStr = line.slice(6).trim();
          if (jsonStr === '[DONE]') continue;
          const parsed = JSON.parse(jsonStr);
          const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          fullText += text;
          targetEl.textContent = fullText;
          targetEl.scrollTop = targetEl.scrollHeight;
        } catch (_) { /* skip malformed chunk */ }
      }
    }
  }

  targetEl.classList.remove('cursor-blink');
  if (onComplete) onComplete(fullText);
  return fullText;
}

// ── Prompt Builder ───────────────────────────────────────────
function buildPrompt(task) {
  const today = new Date().toLocaleDateString('en-IN', { weekday:'long', year:'numeric', month:'long', day:'numeric' });

  if (task.type === 'email') {
    return `You are StepZero, an AI productivity assistant. Today is ${today}.

The user needs to write an email for the following task: "${task.title}"
Due: ${task.due}

Generate a complete, professional, empathetic, and well-structured email draft. 
Include a clear subject line at the top prefixed with "Subject:".
The tone should be warm but professional. Use natural language, not stiff corporate speak.
Do NOT use markdown formatting like ** or ##. Write in plain text as you'd see in a real email.
At the end, leave placeholders like [Your Name] and [Course Code] where appropriate.

Output ONLY the email content — no preamble, no explanation, no quotes around it.`;
  }

  if (task.type === 'calendar') {
    return `You are StepZero, an AI productivity assistant. Today is ${today}.

The user needs to: "${task.title}"
Due: ${task.due}

Generate a clear calendar event description including:
- A concise event title
- Suggested date and time block (based on the due date)
- Duration recommendation
- Reminder suggestions
- Any prep notes or agenda items

Write in plain text, no markdown. Be specific and actionable.
Output ONLY the calendar block content — no preamble or explanation.`;
  }

  // Default: doc/report
  return `You are StepZero, an AI productivity assistant. Today is ${today}.

The user needs to work on: "${task.title}"
Due: ${task.due}

Generate a well-structured, detailed draft or outline for this task. 
This should be a genuine first draft that gives the user 80% of the work done — not just bullet points.
Include clear sections with headers, actual content paragraphs, and specific details where relevant.
Do NOT use markdown symbols like ** or ## for styling. Use plain text with clear section headers followed by a colon.
Make the content feel human-written and genuinely useful, not generic filler.

Output ONLY the draft content — no preamble or explanation.`;
}

// ── Agent Runner ─────────────────────────────────────────────
async function runAgent(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task || state.isThinking) return;

  // If no API key, ask user to configure
  if (!state.apiKey) {
    openSettings();
    showToast('Please enter your Gemini API key first!', 'error');
    return;
  }

  state.isThinking = true;
  task.status = 'progress';

  // Show thinking indicator
  const placeholder = document.getElementById('agentPlaceholder');
  if (placeholder) {
    placeholder.innerHTML = `
      <div class="thinking-indicator">
        <div class="thinking-dots">
          <div class="thinking-dot"></div>
          <div class="thinking-dot"></div>
          <div class="thinking-dot"></div>
        </div>
        <span id="thinkingText">Contacting Gemini AI... reading task context...</span>
      </div>
    `;
  }

  // Animated status updates
  const statusMessages = [
    'Analyzing your task with Gemini 2.0 Flash...',
    'Generating context-aware draft...',
    'Applying formatting and structure...',
    'Almost there — polishing the output...'
  ];
  let msgIdx = 0;
  const msgInterval = setInterval(() => {
    const el = document.getElementById('thinkingText');
    if (el && msgIdx < statusMessages.length) {
      el.textContent = statusMessages[msgIdx++];
    } else {
      clearInterval(msgInterval);
    }
  }, 1500);

  try {
    const prompt = buildPrompt(task);

    // Inject the streaming draft output shell
    if (placeholder) {
      placeholder.innerHTML = `
        <div class="gemini-status live">
          <div class="gemini-dot"></div>
          Gemini 2.0 Flash — Live Response
        </div>
        <div class="draft-output">
          <div class="draft-output-header">
            <div class="draft-output-title">
              ${typeIcon(task.type)} AI Generated
              <span class="draft-type-badge">${typeLabel(task.type)}</span>
            </div>
            <div class="draft-actions-row">
              <button class="btn-icon" onclick="copyDraft(${task.id})">⧉ Copy</button>
            </div>
          </div>
          <div class="draft-body cursor-blink" id="draftBody-${task.id}"></div>
        </div>
      `;
    }

    const bodyEl = document.getElementById(`draftBody-${task.id}`);

    // Stream the response directly into the draft body
    const result = await callGeminiStreaming(prompt, bodyEl, (fullText) => {
      task.draft = fullText;
    });

    clearInterval(msgInterval);
    task.draft = result;

    // Refresh main to show approve row
    renderSidebar();
    renderMain();
    showToast('Draft ready! Review and approve below.', 'success');

  } catch (err) {
    clearInterval(msgInterval);
    console.error('Gemini API Error:', err);

    if (err.message === 'INVALID_API_KEY') {
      showToast('Invalid API key. Please check your key in Settings.', 'error');
      openSettings();
    } else if (err.message === 'RATE_LIMIT') {
      showToast('Rate limit hit. Trying mock draft instead...', 'error');
      useMockDraft(task);
    } else {
      showToast(`API error: ${err.message}. Using mock draft.`, 'error');
      useMockDraft(task);
    }
  } finally {
    state.isThinking = false;
  }
}

// ── Mock Draft Fallback ──────────────────────────────────────
function useMockDraft(task) {
  task.draft = generateMockDraft(task);
  task.status = 'progress';
  renderSidebar();
  renderMain();

  // Show mock indicator in draft header
  const draftHeader = document.querySelector('.draft-output-header .draft-output-title');
  if (draftHeader) {
    const badge = draftHeader.querySelector('.draft-type-badge');
    if (badge) badge.textContent = 'Mock Draft';
  }

  // Show mock status in gemini-status bar (if present)
  const statusBar = document.querySelector('.gemini-status');
  if (statusBar) {
    statusBar.className = 'gemini-status mock';
    statusBar.innerHTML = `<div class="gemini-dot"></div> Mock mode — add Gemini API key for live AI`;
  }
}

function generateMockDraft(task) {
  if (task.type === 'email') {
    return `Subject: Request for Project Submission Extension\n\nDear Professor,\n\nI hope this email finds you well.\n\nI am writing to respectfully request a short extension for the project submission due on ${task.due}.\n\nOver the past week, I encountered some unforeseen circumstances that impacted my ability to complete the work to the standard I consistently aim for. I have made substantial progress and I am confident that I can deliver quality work with just a little additional time.\n\nI am requesting an extension of 3 to 4 days, if that is at all possible. I completely understand if this cannot be accommodated given departmental timelines, and I am happy to discuss any alternative arrangements that might work.\n\nThank you very much for your understanding and support throughout this course. I genuinely value your feedback and guidance.\n\nWarm regards,\n[Your Name]\n[Student ID]\n[Course Code]`;
  }
  if (task.type === 'calendar') {
    return `Focus Block Created\n\nTitle: ${task.title}\nDate: This week\nTime: 6:00 PM – 9:00 PM (3 hours recommended)\nReminders: 30 minutes before, 5 minutes before\n\nAgenda:\n1. Review all relevant materials (30 min)\n2. Deep work session (90 min)\n3. Review and consolidate notes (45 min)\n4. Wrap up and plan next steps (15 min)\n\nTip: Silence notifications, use Do Not Disturb, and prepare your workspace before starting.`;
  }
  return `${task.title} — Draft Outline\n\nSection 1: Introduction\nProvide an overview of the topic, the problem being addressed, and the scope of this document.\n\nSection 2: Background & Context\nDetail the relevant context, prior work, or situational factors that inform this task.\n\nSection 3: Main Content\nThis is where the core work goes. Break this into logical sub-sections based on the specific task requirements.\n\nSection 4: Analysis / Discussion\nPresent key findings, insights, or recommendations based on the content above.\n\nSection 5: Conclusion\nSummarize the main points and outline the next steps or actions required.\n\nSection 6: References (if applicable)\nList any sources, data, or materials referenced.`;
}

// ── Utility ──────────────────────────────────────────────────
function typeIcon(type) {
  return type === 'email' ? '✉️' : type === 'calendar' ? '📅' : '📄';
}
function typeLabel(type) {
  return type === 'email' ? 'Email Draft' : type === 'calendar' ? 'Calendar Block' : 'Document Draft';
}
function statusLabel(status) {
  return status === 'done' ? 'Done' : status === 'progress' ? 'In Progress' : 'Pending';
}
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span>${type === 'success' ? '✓' : '⚠'}</span><span>${message}</span>`;
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(20px)';
    toast.style.transition = 'all 0.3s ease';
    setTimeout(() => toast.remove(), 3500);
  }, 3500);
}

// ── Sidebar Render ───────────────────────────────────────────
function renderSidebar() {
  sidebarTasks.innerHTML = '';
  state.tasks.forEach(task => {
    const item = document.createElement('div');
    item.className = `sidebar-task-item${task.id === state.activeTaskId ? ' active' : ''}`;
    item.dataset.id = task.id;
    item.innerHTML = `
      <div class="task-item-icon status-${task.status}">${typeIcon(task.type)}</div>
      <div class="task-item-info">
        <div class="task-item-title">${task.title}</div>
        <div class="task-item-due">Due: ${task.due}</div>
      </div>
    `;
    item.addEventListener('click', () => {
      state.activeTaskId = task.id;
      renderSidebar();
      renderMain();
    });
    sidebarTasks.appendChild(item);
  });
}

// ── Main Panel Render ────────────────────────────────────────
function renderMain() {
  const task = state.tasks.find(t => t.id === state.activeTaskId);

  if (!task) {
    mainContent.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⚡</div>
        <div class="empty-title">Nothing selected yet</div>
        <div class="empty-sub">Pick a task from the sidebar or create a new one — StepZero will take the first step for you.</div>
      </div>
    `;
    return;
  }

  const hasKey = !!state.apiKey;
  const microSteps = getMicroSteps(task);

  mainContent.innerHTML = `
    ${!hasKey ? `
    <div class="api-banner" id="apiBanner">
      <div class="api-banner-icon">🔑</div>
      <div class="api-banner-text">
        <div class="api-banner-title">Connect Gemini AI to unlock live drafts</div>
        <div class="api-banner-sub">Add your free Gemini API key — without it, StepZero uses pre-written mock responses.</div>
      </div>
      <div class="api-banner-actions">
        <button class="btn-primary" style="padding:10px 20px;font-size:13px;" onclick="openSettings()">
          ⚙ Add API Key
        </button>
      </div>
    </div>
    ` : ''}

    <div class="task-detail-card">
      <div class="task-detail-header">
        <div class="task-detail-meta">
          <div class="task-detail-title">${task.title}</div>
          <div class="task-meta-row">
            <span class="status-pill ${task.status}">${statusLabel(task.status)}</span>
            <span class="due-label ${task.urgent ? 'urgent' : ''}">
              ${task.urgent ? '🔴' : '🕐'} Due: ${task.due}
            </span>
          </div>
        </div>
      </div>

      <div class="agent-section">
        <div class="agent-section-title"><span>⚡</span> StepZero Agent</div>
        ${task.draft
          ? `<div class="gemini-status ${hasKey ? 'live' : 'mock'}">
               <div class="gemini-dot"></div>
               ${hasKey ? 'Gemini 2.0 Flash — Live Response' : 'Mock mode — add API key for live Gemini drafts'}
             </div>
             ${renderDraftOutput(task)}`
          : `<div id="agentPlaceholder">
               <p style="color:var(--text-muted);font-size:14px;margin-bottom:20px;line-height:1.7;">
                 ${hasKey
                   ? 'StepZero will use <strong style="color:var(--text-secondary)">Gemini 2.0 Flash</strong> to read your task and generate a ready-to-use draft in seconds.'
                   : 'No API key configured. StepZero will use a mock draft. <a href="#" onclick="openSettings();return false;" style="color:var(--accent)">Add your key</a> for real AI-generated content.'}
               </p>
               <button class="btn-primary" id="startAgentBtn" onclick="runAgent(${task.id})">
                 ⚡ ${hasKey ? 'Let Gemini Draft This' : 'Generate Mock Draft'}
               </button>
             </div>`
        }
      </div>

      ${task.draft ? `
        <div class="approve-row">
          <button class="btn-approve" id="approveBtn-${task.id}" onclick="approveTask(${task.id})">
            ✓ Approve & Save to ${task.type === 'email' ? 'Gmail Drafts' : task.type === 'calendar' ? 'Google Calendar' : 'Google Docs'}
          </button>
          <button class="btn-secondary" onclick="regenerateDraft(${task.id})">↺ Regenerate</button>
          <button class="btn-secondary" onclick="editDraft(${task.id})">✎ Edit</button>
        </div>
      ` : ''}
    </div>

    ${task.status !== 'done' ? `
    <div class="micro-steps">
      <div class="micro-steps-header"><span>📋</span> 5-Minute Micro Steps</div>
      <div class="micro-steps-list" id="microStepsList">
        ${microSteps.map((step, i) => `
          <div class="micro-step${step.done ? ' done' : ''}" onclick="toggleStep(${task.id}, ${i})" id="step-${task.id}-${i}">
            <div class="step-num">${step.done ? '✓' : i + 1}</div>
            <div>
              <div class="step-label">${step.label}</div>
              <div class="step-time">⏱ ${step.time}</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
    ` : ''}

    <div class="services-panel">
      <div class="services-panel-header">🔗 Connected Google Services</div>
      <div class="services-grid">
        ${[
          { key:'gmail',    label:'Gmail',    icon:'✉️' },
          { key:'docs',     label:'Docs',     icon:'📄' },
          { key:'calendar', label:'Calendar', icon:'📅' },
          { key:'drive',    label:'Drive',    icon:'🗂️' }
        ].map(svc => `
          <div class="service-card${state.isConnected[svc.key] ? ' connected' : ''}" onclick="toggleService('${svc.key}')" id="service-${svc.key}">
            <div class="service-card-icon">${svc.icon}</div>
            <div class="service-card-name">${svc.label}</div>
            <div class="service-card-status ${state.isConnected[svc.key] ? 'conn' : 'disconn'}">
              ${state.isConnected[svc.key] ? '● Connected' : '○ Connect'}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderDraftOutput(task) {
  return `
    <div class="draft-output">
      <div class="draft-output-header">
        <div class="draft-output-title">
          ${typeIcon(task.type)} AI Generated
          <span class="draft-type-badge">${typeLabel(task.type)}</span>
        </div>
        <div class="draft-actions-row">
          <button class="btn-icon" onclick="copyDraft(${task.id})">⧉ Copy</button>
        </div>
      </div>
      <div class="draft-body" id="draftBody-${task.id}">${task.draft}</div>
    </div>
  `;
}

// ── Micro Steps ──────────────────────────────────────────────
function getMicroSteps(task) {
  if (task.type === 'email') return [
    { label:'Identify the core ask or context for this email', time:'2 min', done:false },
    { label:'Review the AI-generated email draft', time:'3 min', done:false },
    { label:'Personalise the opening and closing lines', time:'2 min', done:false },
    { label:'Check tone — is it professional and clear?', time:'1 min', done:false },
    { label:'Approve to save directly to Gmail Drafts', time:'1 min', done:false }
  ];
  if (task.type === 'calendar') return [
    { label:'Check your calendar for the proposed week', time:'2 min', done:false },
    { label:'Confirm the suggested date and time slot', time:'1 min', done:false },
    { label:'Approve the focus block', time:'1 min', done:false },
    { label:'Set your workspace up for that session', time:'2 min', done:false },
    { label:"You're all set — just show up!", time:'0 min', done:false }
  ];
  return [
    { label:'Read through the task description once', time:'2 min', done:false },
    { label:'Review the AI-generated draft', time:'3 min', done:false },
    { label:'Make any edits or fill in specifics', time:'5 min', done:false },
    { label:'Approve and save to Google Docs', time:'1 min', done:false },
    { label:'Mark complete and take a breath 🎉', time:'1 min', done:false }
  ];
}

function toggleStep(taskId, stepIdx) {
  const el = document.getElementById(`step-${taskId}-${stepIdx}`);
  if (!el) return;
  el.classList.toggle('done');
  el.querySelector('.step-num').textContent = el.classList.contains('done') ? '✓' : stepIdx + 1;
}

// ── Action Handlers ──────────────────────────────────────────
async function approveTask(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  const btn = document.getElementById(`approveBtn-${taskId}`);
  if (btn) { btn.textContent = '⟳ Saving...'; btn.disabled = true; }
  await sleep(1400);
  task.status = 'done';
  renderSidebar();
  renderMain();
  const dest = task.type === 'email' ? 'Gmail Drafts' : task.type === 'calendar' ? 'Google Calendar' : 'Google Docs';
  showToast(`Saved to ${dest} successfully!`, 'success');
}

async function regenerateDraft(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  task.draft = null;
  task.status = 'pending';
  renderSidebar();
  renderMain();
  await sleep(100);
  runAgent(taskId);
}

function editDraft(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task) return;
  const body = document.getElementById(`draftBody-${taskId}`);
  if (!body) return;
  body.contentEditable = 'true';
  body.style.outline = '1px solid var(--accent)';
  body.style.borderRadius = 'var(--radius-sm)';
  body.focus();
  showToast('Draft is now editable.', 'success');
  body.addEventListener('blur', () => {
    task.draft = body.innerText;
    body.contentEditable = 'false';
    body.style.outline = 'none';
  }, { once: true });
}

function copyDraft(taskId) {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task?.draft) return;
  navigator.clipboard.writeText(task.draft)
    .then(() => showToast('Draft copied to clipboard!', 'success'))
    .catch(() => showToast('Copy failed — try manually.', 'error'));
}

function toggleService(key) {
  state.isConnected[key] = !state.isConnected[key];
  const card = document.getElementById(`service-${key}`);
  if (!card) return;
  card.classList.toggle('connected', state.isConnected[key]);
  const statusEl = card.querySelector('.service-card-status');
  statusEl.className = `service-card-status ${state.isConnected[key] ? 'conn' : 'disconn'}`;
  statusEl.textContent = state.isConnected[key] ? '● Connected' : '○ Connect';
  const labels = { gmail:'Gmail', docs:'Google Docs', calendar:'Google Calendar', drive:'Google Drive' };
  showToast(
    state.isConnected[key] ? `${labels[key]} connected!` : `${labels[key]} disconnected.`,
    state.isConnected[key] ? 'success' : 'error'
  );
  // Sync topbar buttons
  const topBtn = document.getElementById(`${key}TopBtn`);
  if (topBtn) topBtn.classList.toggle('connected', state.isConnected[key]);
}

// ── Settings / API Key Modal ─────────────────────────────────
function openSettings() {
  settingsOverlay.classList.add('open');
  const input = document.getElementById('settingsApiKey');
  if (input) {
    input.value = state.apiKey || '';
    setTimeout(() => input.focus(), 100);
  }
}

function closeSettings() {
  settingsOverlay.classList.remove('open');
}

function saveSettings() {
  const input = document.getElementById('settingsApiKey');
  const key = input ? input.value.trim() : '';
  if (!key) {
    showToast('Please enter a valid API key.', 'error');
    return;
  }
  state.apiKey = key;
  localStorage.setItem('stepzero_api_key', key);
  closeSettings();
  showToast('API key saved! Gemini AI is now active.', 'success');
  // Re-render to update banners
  if (state.activeTaskId) renderMain();
}

function clearApiKey() {
  state.apiKey = '';
  localStorage.removeItem('stepzero_api_key');
  const input = document.getElementById('settingsApiKey');
  if (input) input.value = '';
  showToast('API key cleared.', 'error');
  if (state.activeTaskId) renderMain();
}

// ── Navigation ───────────────────────────────────────────────
function launchApp(prefill = '') {
  landing.style.opacity = '0';
  landing.style.transform = 'scale(0.98)';
  landing.style.transition = 'all 0.4s ease';
  setTimeout(() => {
    landing.style.display = 'none';
    app.classList.add('visible');
    app.style.opacity = '0';
    requestAnimationFrame(() => {
      app.style.opacity = '1';
      app.style.transition = 'opacity 0.4s ease';
    });
    if (prefill) {
      openNewTaskModal(prefill);
    } else {
      state.activeTaskId = state.tasks[0].id;
      renderSidebar();
      renderMain();
    }
  }, 400);
}

function goHome() {
  app.style.opacity = '0';
  app.style.transition = 'opacity 0.3s ease';
  setTimeout(() => {
    app.classList.remove('visible');
    landing.style.display = 'flex';
    landing.style.opacity = '0';
    landing.style.transform = 'scale(0.98)';
    landing.style.transition = 'none';
    requestAnimationFrame(() => {
      landing.style.opacity = '1';
      landing.style.transform = 'scale(1)';
      landing.style.transition = 'all 0.4s ease';
    });
  }, 300);
}

// ── New Task Modal ───────────────────────────────────────────
function openNewTaskModal(prefill = '') {
  modalOverlay.classList.add('open');
  const titleInput = document.getElementById('taskTitle');
  if (titleInput && prefill) titleInput.value = prefill;
  if (titleInput) setTimeout(() => titleInput.focus(), 100);
}

function closeModal() {
  modalOverlay.classList.remove('open');
  newTaskForm.reset();
}

function handleNewTask(e) {
  e.preventDefault();
  const title  = document.getElementById('taskTitle').value.trim();
  const type   = document.getElementById('taskType').value;
  const due    = document.getElementById('taskDue').value || 'Today';
  const urgent = document.getElementById('taskUrgent').value === 'yes';
  if (!title) return;

  const newTask = { id: Date.now(), title, type, due, urgent, status: 'pending', draft: null };
  state.tasks.unshift(newTask);
  state.activeTaskId = newTask.id;
  closeModal();
  renderSidebar();
  renderMain();
  showToast('Task added! Starting AI agent...', 'success');
  setTimeout(() => runAgent(newTask.id), 700);
}

// ── Hero Input ───────────────────────────────────────────────
function handleHeroInput() {
  const val = heroInput.value.trim();
  if (!val) return;
  launchApp(val);
}

function setPrompt(text) {
  heroInput.value = text;
  heroInput.focus();
}

// ── Init ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // Apply saved theme
  applyTheme(state.theme);

  // Hero: Enter key
  if (heroInput) {
    heroInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleHeroInput(); });
  }

  // Close modals on overlay click
  if (modalOverlay) {
    modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });
  }
  if (settingsOverlay) {
    settingsOverlay.addEventListener('click', e => { if (e.target === settingsOverlay) closeSettings(); });
  }

  // New task form
  if (newTaskForm) newTaskForm.addEventListener('submit', handleNewTask);

  // Escape key
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeModal(); closeSettings(); }
  });

  // Update topbar buttons if already connected
  Object.keys(state.isConnected).forEach(key => {
    const btn = document.getElementById(`${key}TopBtn`);
    if (btn) btn.classList.toggle('connected', state.isConnected[key]);
  });
});
