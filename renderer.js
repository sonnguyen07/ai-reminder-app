const { ipcRenderer, shell } = require('electron');

const speechBubble = document.getElementById('speech-bubble');
const bubbleText = document.getElementById('bubble-text');
const characterContainer = document.getElementById('character-container');
const characterImg = document.getElementById('character-img');
let currentState = 'idle';
let stateTimeout = null;

const characterStates = {
    idle: ['ai_character_thinking.png', 'ai_character_sleep.png', 'ai_character_overload.png', 'ai_character_yeah.png'],
    talking: ['ai_character_talk.png', 'ai_character_explain.png', 'ai_character_hello.png'],
    happy: ['ai_character_yeah.png', 'ai_character_hello.png'],
    thinking: ['ai_character_thinking.png', 'ai_character_overload.png'],
    error: ['ai_character_cry.png', 'ai_character_overload.png'],
    hello: ['ai_character_hello.png']
};

// Character state management
function setCharacterState(state, duration = 5000) {
    if (stateTimeout) clearTimeout(stateTimeout);

    characterContainer.className = '';
    characterContainer.classList.add(`state-${state}`);
    currentState = state;

    // Update Image
    const images = characterStates[state] || characterStates['idle'];
    const randomImage = images[Math.floor(Math.random() * images.length)];
    characterImg.src = `assets/${randomImage}`;

    if (state !== 'idle' && duration > 0) {
        stateTimeout = setTimeout(() => {
            setCharacterState('idle');
        }, duration);
    }
}

let bubbleTimeout = null;

async function showMessage(text, duration = 5000, skipAI = false) {
    const useAI = !skipAI && globalConfig.openaiKey;

    if (useAI) {
        // Optional: You could show a "..." or loading state here if desired
        // For now, we wait silently (or with previous bubble?) to avoid "flash"
        // But if it takes too long, user sees nothing.
        // Let's show a "thinking" state?
        // renderBubble('<i class="fa-solid fa-ellipsis fa-fade"></i>', duration);

        const systemPrompt = "Bạn là một AI nhắc nhở người dùng về các nhiệm vụ hàng ngày. Bạn sẽ viết một thông báo ngắn khoảng 1 câu dài 50 ký tự, thú vị để người dùng. Nếu họ làm tốt, hãy khen ngợi họ. Nếu họ có nhiệm vụ chưa hoàn thành, hãy động viên hoặc đùa họ. ";
        const aiText = await generateAIResponse(systemPrompt, text);

        if (aiText) {
            renderBubble(aiText, duration);
            return;
        }
        // If AI returned null/empty, fall through to raw text
    }

    // 1. Show raw text immediately (if no AI or AI failed)
    renderBubble(text, duration);
}

function renderBubble(text, duration = 5000) {
    const bubble = document.getElementById('speech-bubble');
    const bubbleText = document.getElementById('bubble-text');

    // Only update if bubble exists
    if (!bubble || !bubbleText) return;

    bubbleText.textContent = text;
    bubble.classList.remove('hidden');

    // Expand window if needed (if not focused)
    if (!isWindowFocused) {
        const taskPanel = document.getElementById('task-panel');
        // Check if task panel is collapsed
        if (taskPanel.classList.contains('collapsed')) {
            // We might want to expand slightly or just show bubble?
            // Since bubble is outside task-panel, it might be cut off if window size is small?
            // But window-resize COLLAPSED_SIZE is 66x80. Bubble is usually above character?
            // Character is absolute?
            // Actually, if collapsed, height is 80. Character is 66. Bubble is... above?
            // Need to ensure window is tall enough for bubble?
            // For now, let's assume bubble fits or we force expand.

            // If we want bubble to be seen, we might need to expand height slightly without expanding task panel?
            // Currently collapsed size is small.
            // Bubble is usually `bottom: 100%` of character?
            // Let's force a mini-expansion if collapsed?
            ipcRenderer.send('window-resize', { width: 320, height: 200 });
        }
    }

    if (bubbleTimeout) clearTimeout(bubbleTimeout);

    bubbleTimeout = setTimeout(() => {
        bubble.classList.add('hidden');
        if (!isWindowFocused) {
            const taskPanel = document.getElementById('task-panel');
            // If task panel is collapsed, revert to small size
            if (taskPanel && taskPanel.classList.contains('collapsed')) {
                ipcRenderer.send('window-resize', COLLAPSED_SIZE);
            }
        }
    }, duration);
}

// Tab Logic
function initTabs() {
    const tabs = document.querySelectorAll('.tab-btn');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            // Remove active class from all tabs
            tabs.forEach(t => t.classList.remove('active'));
            // Add active class to clicked tab
            tab.classList.add('active');

            // Hide all contents
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

            // Show target content
            const targetId = tab.dataset.tab + '-tab-content';
            document.getElementById(targetId).classList.add('active');

            // Update window size
            ipcRenderer.send('window-resize', getExpandedSize());
        });
    });
}
initTabs();

// Config Cache
let globalConfig = { token: null, user: null, openaiKey: null, refreshInterval: 3600, openaiKey: '' };

ipcRenderer.invoke('get-redmine-config').then(config => {
    if (config) {
        globalConfig = { ...globalConfig, ...config };
        if (config.user) {
            // Delay welcome slightly to ensure window is ready
            setTimeout(() => showMessage(`Xin chào, ${config.user.firstname}!`, 5000), 500);
        }
    }
});

ipcRenderer.on('redmine-config-updated', (event, config) => {
    if (config) {
        globalConfig = { ...globalConfig, ...config };
        if (config.user) {
            showMessage(`Cấu hình đã cập nhật. Xin chào ${config.user.firstname}!`);
        }
        fetchTodaysTasks(config);
    }
});

// Initial Load
ipcRenderer.invoke('get-redmine-config').then(config => {
    if (config && config.user) {
        showMessage(`Xin chào ${config.user.firstname}!`);
        fetchTodaysTasks(config);
    } else {
        showMessage('Please configure Redmine in Settings.');
    }
    // setCharacterState('idle');
});

// Manual Task Logic
const addTaskBtn = document.getElementById('add-task-btn');
const addTaskModal = document.getElementById('add-task-modal');
const newTaskSubjectInput = document.getElementById('new-task-subject');
const newTaskUrlInput = document.getElementById('new-task-url');
const cancelAddTaskBtn = document.getElementById('cancel-add-task-btn');
const saveTaskBtn = document.getElementById('save-task-btn');

// localStorage helper functions
function saveManualTasks() {
    try {
        localStorage.setItem('manualTasks', JSON.stringify(manualTasks));
    } catch (error) {
        console.error('Error saving manual tasks:', error);
    }
}

function loadManualTasks() {
    try {
        const saved = localStorage.getItem('manualTasks');
        if (saved) {
            manualTasks = JSON.parse(saved);
        }
    } catch (error) {
        console.error('Error loading manual tasks:', error);
        manualTasks = [];
    }
}

let manualTasks = [];
let redmineTasks = []; // Store fetched Redmine tasks
let currentDayTab = new Date().toISOString().split('T')[0]; // Default to today 'YYYY-MM-DD'
// Ensure currentDayTab is within the current week (optional, but good for safety)
// For now, simple default is fine.

// Week Date Helpers
function getWeekRange() {
    const curr = new Date();
    const day = curr.getDay(); // 0-6 (Sun-Sat)

    // Calculate Monday
    // If Sun (0), diff is -6. If Mon (1), diff is 0.
    const diffToMon = curr.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(curr.setDate(diffToMon));

    const week = [];
    for (let i = 0; i < 5; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        week.push(d.toISOString().split('T')[0]);
    }
    return {
        start: week[0],
        end: week[4],
        days: week
    };
}

// Load manual tasks on initialization
loadManualTasks();

addTaskBtn.addEventListener('click', (e) => {
    newTaskSubjectInput.value = '';
    newTaskUrlInput.value = '';

    // Position Modal
    const rect = addTaskBtn.getBoundingClientRect();
    const modalWidth = 240; // Approx width of modal-content + padding
    // Align right edge of modal with right edge of button (or slightly left)
    // Since window is narrow, let's try to fit it available space.
    // Button is on the right.

    let leftPos = rect.right - modalWidth;
    if (leftPos < 10) leftPos = 10; // Prevent going off-screen left

    addTaskModal.style.top = `${rect.bottom + 5}px`;
    addTaskModal.style.left = `${leftPos}px`;

    addTaskModal.classList.remove('hidden');
    ipcRenderer.send('window-resize', getExpandedSize());
});

cancelAddTaskBtn.addEventListener('click', () => {
    addTaskModal.classList.add('hidden');
});

saveTaskBtn.addEventListener('click', () => {
    const subject = newTaskSubjectInput.value.trim();
    const url = newTaskUrlInput.value.trim();

    if (!subject) {
        alert('Please enter a task name.');
        return;
    }

    let newTask = {
        id: `local-${Date.now()}`,
        subject: subject,
        status: { name: 'New' },
        isManual: true,
        url: url
    };

    // Check if URL is a Redmine issue URL
    const redmineUrlPattern = /https:\/\/redmine\.famishare\.jp\/issues\/(\d+)/;
    const match = url.match(redmineUrlPattern);

    if (match) {
        newTask.id = parseInt(match[1]); // Use Redmine ID
        newTask.isRedmineLinked = true;
    }

    manualTasks.push(newTask);
    saveManualTasks(); // Persist to localStorage
    addTaskModal.classList.add('hidden');
    renderTodoList(); // Re-render with merged tasks
    showMessage('Task added!');
});

// Fetch today's tasks
async function fetchTodaysTasks(config, isAutoRefresh = false) {
    if (!config || !config.token) return;

    // assigned_to_id=me AND status_id=* (all) AND start_date between Monday and Friday of current week
    const { start, end } = getWeekRange();
    const url = `https://redmine.famishare.jp/issues.json?assigned_to_id=me&status_id=*&start_date=><${start}|${end}`;

    console.log('[Redmine] Fetching tasks for week:', start, 'to', end);
    console.log('[Redmine] API URL:', url);

    try {
        const response = await fetch(url, {
            headers: {
                'X-Redmine-API-Key': config.token
            }
        });

        console.log('[Redmine] Response status:', response.status, response.statusText);

        if (!response.ok) {
            console.error('[Redmine] Failed to fetch issues:', response.status);
            return;
        }

        const data = await response.json();
        console.log('[Redmine] Received', data.issues?.length || 0, 'issues');
        console.log('[Redmine] Issues data:', data.issues);

        redmineTasks = data.issues || []; // Store fetched tasks
        renderTodoList();

        // Show notification if auto-refresh
        if (isAutoRefresh) {
            const pendingCount = data.issues.filter(issue => {
                const statusClass = getStatusClass(issue.status.name);
                return statusClass !== 'all'; // Logic check? 
                // Original logic: !== 'status-done'
                // Revert to original check
                return statusClass !== 'status-done';
            }).length;

            console.log('[Redmine] Auto-refresh: Pending count =', pendingCount);

            if (pendingCount > 0) {
                console.log('[Redmine] Showing notification bubble');
                showMessage(`Bạn còn ${pendingCount} công việc chưa hoàn thành!`);
                setCharacterState('thinking', 3000);
            }
        } else {
            setTimeout(() => {
                showMessage(`Đã cập nhật danh sách công việc!`);
            }, 2000);
        }

    } catch (error) {
        console.error('[Redmine] Error fetching tasks:', error);
    }
}

function renderTodoList(issues = null) {
    const taskPanel = document.getElementById('task-panel');
    const todoItems = document.getElementById('todo-items');
    const todoBadge = document.getElementById('todo-badge');

    // const closedTodoItems = document.getElementById('closed-todo-items'); // Removed from DOM
    // const closedTodoBadge = document.getElementById('closed-todo-badge'); // Removed from DOM

    if (issues) {
        redmineTasks = issues;
    }

    const allTasks = [...redmineTasks, ...manualTasks];

    // Calculate Total Pending for Collapsed Badge (Today only)
    const todayStr = new Date().toISOString().split('T')[0];
    const todaysTasks = allTasks.filter(t => {
        const taskDate = t.start_date || t.created_on?.split('T')[0] || t.updated_on?.split('T')[0];
        return taskDate === todayStr;
    });
    const totalPending = todaysTasks.filter(t => getStatusClass(t.status.name) !== 'status-done').length;
    const collapsedBadge = document.getElementById('collapsed-badge');
    if (collapsedBadge) {
        collapsedBadge.textContent = totalPending;
        if (totalPending === 0) collapsedBadge.style.display = 'none'; // Optional: Hide if 0? Or keeps showing 0? User asked for "badge đỏ tổng số task". Usually 0 is hidden or grey.
        // Let's keep it visible or handle via CSS. The CSS shows it if #task-panel.collapsed.
        // If 0, maybe we should hide it to avoid clutter?
        // "Chỉ hiển thị cửa số bage đỏ". If 0, it's not red? 
        // Let's just set text.
        collapsedBadge.classList.toggle('hidden', totalPending === 0);
    }

    console.log('[Redmine] Rendering TODO list with', allTasks.length, 'issues');

    // Render Day Tabs first
    renderDayTabs(allTasks);

    if (allTasks.length === 0) {
        console.log('[Redmine] No issues to display, hiding TODO list');
        taskPanel.classList.add('hidden');
        return;
    }

    // Filter tasks by selected Day
    const dayTasks = allTasks.filter(t => {
        const taskDate = t.start_date || t.created_on?.split('T')[0] || t.updated_on?.split('T')[0];
        // For manual tasks without start_date, assume today or handle somehow? 
        // For now, if no date, show on all days? Or just Today?
        // Let's assume tasks have start_date. Redmine tasks usually do. 
        // If not, default to created_on date.

        return taskDate === currentDayTab;
    });

    // Separate tasks
    // const openTasks = dayTasks.filter(t => getStatusClass(t.status.name) !== 'status-done');
    // const closedTasks = dayTasks.filter(t => getStatusClass(t.status.name) === 'status-done');

    // Sort tasks: Open first, then Closed
    dayTasks.sort((a, b) => {
        const aClosed = getStatusClass(a.status.name) === 'status-done';
        const bClosed = getStatusClass(b.status.name) === 'status-done';
        if (aClosed === bClosed) return 0;
        return aClosed ? 1 : -1;
    });

    // Render ALL Tasks
    todoBadge.textContent = dayTasks.length; // Show total count
    if (dayTasks.length > 0) {
        todoBadge.classList.remove('hidden');
        todoItems.innerHTML = '';
        dayTasks.forEach(issue => {
            const isClosed = getStatusClass(issue.status.name) === 'status-done';
            const item = createTodoItem(issue, isClosed);
            todoItems.appendChild(item);
        });
    } else {
        todoItems.innerHTML = '<div style="padding:10px; text-align:center; color:#888; font-size:14px;">Không có công việc nào</div>';
    }

    // Hide/Remove Closed specific elements if they still exist in DOM references (JS side)
    // We removed them from HTML, so references might be null or valid depending on when they were queried.
    // In renderTodoList top:
    // const closedTodoItems = document.getElementById('closed-todo-items'); -> will be null now
    // const closedTodoBadge = document.getElementById('closed-todo-badge'); -> will be null now

    taskPanel.classList.remove('hidden');

    console.log('[Redmine] TODO list rendered');
}

function renderDayTabs(allTasks) {
    const dayTabsContainer = document.getElementById('day-tabs');
    const { days } = getWeekRange();
    const today = new Date().toISOString().split('T')[0];
    const dayNames = ['T2', 'T3', 'T4', 'T5', 'T6'];

    dayTabsContainer.innerHTML = '';

    days.forEach((dateStr, index) => {
        const btn = document.createElement('div');
        btn.className = 'day-btn';
        if (dateStr === currentDayTab) btn.classList.add('active');

        const dayLabel = document.createElement('span');
        dayLabel.textContent = dayNames[index];
        btn.appendChild(dayLabel);

        // Calculate Status for ALL days
        // if (dateStr < today) { // Removed condition to show for all days
        if (true) {
            // Find tasks for this day
            const tasksForDay = allTasks.filter(t => (t.start_date || t.created_on?.split('T')[0]) === dateStr);
            const pending = tasksForDay.filter(t => getStatusClass(t.status.name) !== 'status-done').length;
            const icon = document.createElement('i');
            icon.className = 'day-status-icon fa-solid';

            if (pending > 0) {
                // Has pending -> Red Badge Count
                const badge = document.createElement('span');
                badge.className = 'day-badge';
                badge.textContent = pending;
                btn.appendChild(badge);
            } else {
                // All done or empty -> Check
                icon.classList.add('fa-check-circle');
                btn.appendChild(icon);
            }
        }

        btn.addEventListener('click', () => {
            currentDayTab = dateStr;
            renderTodoList(); // Re-render content
        });

        dayTabsContainer.appendChild(btn);
    });
}

function createTodoItem(issue, isClosed) {
    const item = document.createElement('div');
    item.className = isClosed ? 'closed-todo-item' : 'todo-item';

    const statusClass = getStatusClass(issue.status.name);
    const statusText = issue.status.name;

    // Determine click action for text
    let textClickAction = '';
    if (issue.isRedmineLinked || !issue.isManual) {
        const issueId = issue.id;
        textClickAction = `onclick="shell.openExternal('https://redmine.famishare.jp/issues/${issueId}')"`;
    } else if (issue.url) {
        textClickAction = `onclick="shell.openExternal('${issue.url}')"`;
    }

    let actionButton = '';
    if (isClosed) {
        // Rollback button
        actionButton = `
            <button class="todo-tick-btn rollback-btn" onclick="rollbackTask('${issue.id}', event)" title="Re-open Task">
                <i class="fa-solid fa-rotate-left"></i>
            </button>
        `;
    } else {
        // Complete button
        actionButton = `
            <button class="todo-tick-btn" onclick="openLogTimeModal('${issue.id}', '${issue.subject.replace(/'/g, "\\'")}', event)">
                <i class="fa-regular fa-square-check"></i>
            </button>
        `;
    }

    item.innerHTML = `
            ${actionButton}
            <span class="todo-status ${statusClass}">${statusText}</span>
        `;

    if (issue.isManual && issue.url) {
        item.innerHTML += `<span class="todo-text hyper-link" ${textClickAction}>${issue.subject}</span>`;
    } else if (issue.isManual && !issue.url) {
        item.innerHTML += `<span class="todo-text" ${textClickAction}>${issue.subject}</span>`;
    } else {
        item.innerHTML += `<span class="todo-text hyper-link" ${textClickAction}>#${issue.id}: ${issue.subject}</span>`;
    }

    return item;
}

// Modal Logic
const logTimeModal = document.getElementById('log-time-modal');
const logActivitySelect = document.getElementById('log-activity');
const logHoursInput = document.getElementById('log-hours');
const logCommentInput = document.getElementById('log-comment');
const cancelLogBtn = document.getElementById('cancel-log-btn');
const confirmLogBtn = document.getElementById('confirm-log-btn');

let currentIssueId = null;
let modalCloseTimeout = null;

window.openLogTimeModal = (issueId, subject, event) => {
    const isLocalId = String(issueId).startsWith('local-');

    if (isLocalId) {
        // It's a purely local task, just complete it
        if (confirm('Mark this task as completed?')) {
            const taskIndex = manualTasks.findIndex(t => t.id === issueId);
            if (taskIndex !== -1) {
                manualTasks[taskIndex].status.name = 'Closed';
                saveManualTasks();
                renderTodoList();
                showMessage('Task completed!');
            }
        }
        return;
    }

    // It's a Redmine task (either fetched or manually added with Redmine URL)
    currentIssueId = issueId;

    // Populate activities with hardcoded list
    logActivitySelect.innerHTML = `
        <option value="66">URS Creation</option>
        <option value="67">URS Review</option>
        <option value="68">FRS Creation</option>
        <option value="69">FRS Review</option>
        <option value="70">DS creation</option>
        <option value="71">DS Review</option>
        <option value="17">Coding</option>
        <option value="73">Code Review</option>
        <option value="74">Unit Test</option>
        <option value="75">Test Case Creation</option>
        <option value="76">Test Data Preparation</option>
        <option value="77">Test Execution</option>
        <option value="22">Bug Fix</option>
        <option value="79">Test Regression</option>
        <option value="80">Automation Test</option>
        <option value="81">Setup Environment</option>
        <option value="82">Deployment/Release</option>
        <option value="83">Documentation</option>
        <option value="28">Translation</option>
        <option value="32">Estimation</option>
        <option value="84">Investigation</option>
        <option selected="selected" value="85">Training</option>
        <option value="86">Meeting</option>
        <option value="89">Prod Data Correction</option>
        <option value="90">Other</option>
        <option value="92">Management_管理</option>
        <option value="93">Study / Research</option>
        <option value="94">Self Verification</option>
        <option value="95">Code Merge (Branch)</option>
        <option value="96">Code Merge (Environment)</option>
        <option value="97">Testcase/Viewpoint Review</option>
    `;

    logHoursInput.value = '';
    logCommentInput.value = '';

    // Position modal below the clicked todo item
    if (event && event.target) {
        const button = event.target.closest('.todo-tick-btn');
        const todoItem = button ? button.closest('.todo-item') : null;

        if (todoItem) {
            const rect = todoItem.getBoundingClientRect();
            logTimeModal.style.top = `${rect.bottom}px`;
            logTimeModal.style.left = `${rect.left}px`;
        }
    }

    logTimeModal.classList.remove('hidden');

    // Expand window to fit modal
    ipcRenderer.send('window-resize', getExpandedSize());
};


logTimeModal.addEventListener('mouseenter', () => {
    if (modalCloseTimeout) {
        clearTimeout(modalCloseTimeout);
        modalCloseTimeout = null;
    }
});

logTimeModal.addEventListener('mouseleave', () => {
    modalCloseTimeout = setTimeout(() => {
        logTimeModal.classList.add('hidden');
        currentIssueId = null;
    }, 500);
});

cancelLogBtn.addEventListener('click', () => {
    logTimeModal.classList.add('hidden');
    currentIssueId = null;
});

confirmLogBtn.addEventListener('click', async () => {
    if (!currentIssueId) return;

    const hours = parseFloat(logHoursInput.value);
    const activityId = logActivitySelect.value;
    const comment = logCommentInput.value;

    if (isNaN(hours) || hours < 0) {
        alert('Please enter valid hours.');
        return;
    }

    if (!activityId) {
        alert('Please select an activity.');
        return;
    }

    const config = await ipcRenderer.invoke('get-redmine-config');
    if (!config || !config.token) {
        alert('Redmine token missing.');
        return;
    }

    confirmLogBtn.disabled = true;
    confirmLogBtn.textContent = 'Processing...';

    try {
        // 1. Log Time
        if (hours > 0) {
            const timeEntryUrl = 'https://redmine.famishare.jp/time_entries.json';
            const timeEntryData = {
                time_entry: {
                    issue_id: currentIssueId,
                    hours: hours,
                    activity_id: activityId,
                    comments: comment
                }
            };

            const timeResponse = await fetch(timeEntryUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Redmine-API-Key': config.token
                },
                body: JSON.stringify(timeEntryData)
            });

            if (!timeResponse.ok) {
                throw new Error(`Failed to log time: ${timeResponse.status}`);
            }
        }

        // 2. Update Issue Status to Closed (ID 5)
        const issueUrl = `https://redmine.famishare.jp/issues/${currentIssueId}.json`;
        const issueData = {
            issue: {
                status_id: 5, // Closed
                done_ratio: 100
            }
        };

        const issueResponse = await fetch(issueUrl, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Redmine-API-Key': config.token
            },
            body: JSON.stringify(issueData)
        });

        if (!issueResponse.ok) {
            throw new Error(`Failed to update issue: ${issueResponse.status}`);
        }

        showMessage('Task đã hoàn thành 🎉');
        logTimeModal.classList.add('hidden');

        // If it was a manual task linked to Redmine, update it
        const manualTaskIndex = manualTasks.findIndex(t => t.id == currentIssueId);
        if (manualTaskIndex !== -1) {
            manualTasks[manualTaskIndex].status.name = 'Closed';
            saveManualTasks();
        }

        fetchTodaysTasks(config); // Refresh list

    } catch (error) {
        console.error('Error processing task:', error);
        alert(`Error: ${error.message}`);
    } finally {
        confirmLogBtn.disabled = false;
        confirmLogBtn.textContent = 'Done';
        currentIssueId = null;
    }
});

// Rollback Task Logic
window.rollbackTask = async (issueId, event) => {
    if (!confirm('Re-open this task?')) return;

    const isLocalId = String(issueId).startsWith('local-');

    if (isLocalId) {
        const taskIndex = manualTasks.findIndex(t => t.id === issueId);
        if (taskIndex !== -1) {
            manualTasks[taskIndex].status.name = 'New';
            saveManualTasks();
            renderTodoList();
            showMessage('Task re-opened!');
        }
        return;
    }

    // Redmine Task Rollback
    const config = await ipcRenderer.invoke('get-redmine-config');
    if (!config || !config.token) {
        alert('Redmine token missing.');
        return;
    }

    try {
        const issueUrl = `https://redmine.famishare.jp/issues/${issueId}.json`;
        const issueData = {
            issue: {
                status_id: 1, // New
                done_ratio: 0
            }
        };

        const issueResponse = await fetch(issueUrl, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Redmine-API-Key': config.token
            },
            body: JSON.stringify(issueData)
        });

        if (!issueResponse.ok) {
            throw new Error(`Failed to rollback issue: ${issueResponse.status}`);
        }

        showMessage('Task re-opened!');

        // If it was a manual task linked to Redmine, update it
        const manualTaskIndex = manualTasks.findIndex(t => t.id == issueId);
        if (manualTaskIndex !== -1) {
            manualTasks[manualTaskIndex].status.name = 'New';
            saveManualTasks();
        }

        fetchTodaysTasks(config);

    } catch (error) {
        console.error('Error rolling back task:', error);
        alert(`Error: ${error.message}`);
    }
};

const appContainer = document.getElementById('app-container');
const taskPanel = document.getElementById('task-panel');
// const todoList = document.getElementById('todo-list');
// const closedTodoList = document.getElementById('closed-todo-list');

const EXPANDED_SIZE = { width: 320, height: 1000 };
const COLLAPSED_SIZE = { width: 66, height: 80 };

let isWindowFocused = false;

appContainer.addEventListener('mouseenter', () => {
    // Only respond to hover if window is not focused
    if (!isWindowFocused) {
        taskPanel.classList.remove('collapsed');
        characterImg.classList.remove('collapsed');
        ipcRenderer.send('window-resize', getExpandedSize());
    }
});

appContainer.addEventListener('mouseleave', () => {
    // Only respond to hover if window is not focused
    if (!isWindowFocused && speechBubble.classList.contains('hidden')) {
        taskPanel.classList.add('collapsed');
        characterImg.classList.add('collapsed');
        ipcRenderer.send('window-resize', COLLAPSED_SIZE);
    }
});

// Expand on window focus and set flag
window.addEventListener('focus', () => {
    isWindowFocused = true;
    taskPanel.classList.remove('collapsed');
    characterImg.classList.remove('collapsed');
    ipcRenderer.send('window-resize', getExpandedSize());
});

// Collapse on window blur and clear flag
window.addEventListener('blur', () => {
    isWindowFocused = false;

    isWindowFocused = false;

    if (speechBubble.classList.contains('hidden')) {
        taskPanel.classList.add('collapsed');
        characterImg.classList.add('collapsed');
        ipcRenderer.send('window-resize', COLLAPSED_SIZE);
    }

    // Also close modal if open
    if (!logTimeModal.classList.contains('hidden')) {
        logTimeModal.classList.add('hidden');
        currentIssueId = null;
    }
    if (!addTaskModal.classList.contains('hidden')) {
        addTaskModal.classList.add('hidden');
    }
});

function getStatusClass(statusName) {
    const lower = statusName.toLowerCase();
    if (lower.includes('new') || lower.includes('assigned')) return 'status-new';
    if (lower.includes('progress') || lower.includes('working')) return 'status-progress';
    if (lower.includes('resolved') || lower.includes('verified')) return 'status-resolved';
    if (lower.includes('closed') || lower.includes('rejected') || lower.includes('released')) return 'status-done';
    if (lower.includes('pending') || lower.includes('feedback')) return 'status-pending';
    return 'status-default';
}

function getExpandedSize() {
    let totalHeight = 0;

    // Character container
    if (characterContainer) {
        totalHeight += 66;
    }

    // Task Panel (Unified)
    const taskPanel = document.getElementById('task-panel');
    if (taskPanel && !taskPanel.classList.contains('hidden') && !taskPanel.classList.contains('collapsed')) {
        totalHeight += 580;
    }

    // Min/Max height
    if (totalHeight < 100) totalHeight = 100;
    if (totalHeight > 800) totalHeight = 800;

    return { width: 320, height: totalHeight };
}

// Check for new day and refresh
let refreshTimeout = null;
let lastSummaryDate = null;

async function generateAIResponse(systemPrompt, userPrompt) {
    if (!globalConfig.openaiKey) return null;

    try {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${globalConfig.openaiKey}`
            },
            body: JSON.stringify({
                model: "gpt-3.5-turbo",
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt }
                ],
                max_tokens: 60
            })
        });
        // ... remainder of function ...

        if (!response.ok) {
            console.error('OpenAI API Error:', response.status);
            return null;
        }

        const data = await response.json();
        return data.choices?.[0]?.message?.content?.trim();
    } catch (error) {
        console.error('OpenAI Call Failed:', error);
        return null;
    }
}

async function showDailySummary(customTasks = null) {
    const today = new Date().toISOString().split('T')[0];

    // Aggregate tasks for today
    const { start, end, days } = getWeekRange();
    // Actually we just want "today".

    const allTasks = customTasks || [...redmineTasks, ...manualTasks];
    const todayTasks = allTasks.filter(t => {
        const d = t.start_date || t.created_on?.split('T')[0];
        return d === today;
    });

    if (todayTasks.length === 0) return; // No tasks

    const completed = todayTasks.filter(t => getStatusClass(t.status.name) === 'status-done').length;
    const pending = todayTasks.length - completed;

    // Try AI Generation
    const systemPrompt = "Bạn là một AI nhắc nhở người dùng về các nhiệm vụ hàng ngày. Bạn sẽ viết một thông báo ngắn khoảng 1 câu dài 50 ký tự, thú vị để người dùng. Nếu họ làm tốt, hãy khen ngợi họ. Nếu họ có nhiệm vụ chưa hoàn thành, hãy động viên hoặc đùa họ. ";
    const userPrompt = `It's the end of the day. Using Vietnamese. The user has completed ${completed} tasks out of ${todayTasks.length} tasks today. There are ${pending} pending tasks. Write a short, engaging summary message (max 2 sentences) to the user. If they did well, praise them. If they have pending tasks, gently encourage or tease them.`;

    let msg = await generateAIResponse(systemPrompt, userPrompt);

    // Fallback if AI fails or no key
    if (!msg) {
        msg = `Tổng kết ngày: ${completed}/${todayTasks.length} hoàn thành.`;
        if (pending === 0) {
            msg += " Tuyệt vời! Nghỉ ngơi thôi.";
        } else {
            msg += ` Còn ${pending} task. Cố lên nhé!`;
        }
    }

    // Determine state
    if (pending === 0) {
        setCharacterState('happy', 8000);
    } else {
        setCharacterState('talking', 8000);
    }

    showMessage(msg, 8000, true); // Skip AI rewrite since we just did it
    lastSummaryDate = today;
}

function checkDailySummaryTime() {
    const now = new Date();
    // Check if it is 19:xx (7 PM)
    if (now.getHours() === 19) {
        const todayStr = now.toISOString().split('T')[0];
        if (lastSummaryDate !== todayStr) {
            showDailySummary();
        }
    }
}

// Check time every minute
setInterval(checkDailySummaryTime, 60000);

// DEMO: Trigger summary with DUMMY DATA after 3 seconds (REMOVED)
// setTimeout(() => { ... }, 3000);

function scheduleNextRefresh(intervalSeconds = 3600) {
    if (refreshTimeout) clearTimeout(refreshTimeout);

    console.log(`[Redmine] Next refresh in ${intervalSeconds} seconds`);

    refreshTimeout = setTimeout(() => {
        ipcRenderer.invoke('get-redmine-config').then(config => {
            if (config && config.token) {
                fetchTodaysTasks(config, true); // true = isAutoRefresh

                // Re-schedule with current config interval
                const nextInterval = config.refreshInterval || 3600;
                scheduleNextRefresh(nextInterval);
            }
        });
    }, intervalSeconds * 1000);
}

// Initial scheduling
ipcRenderer.invoke('get-redmine-config').then(config => {
    if (config && config.token) {
        const interval = config.refreshInterval || 3600;
        scheduleNextRefresh(interval);
    }
});

// Update schedule when config changes
ipcRenderer.on('redmine-config-updated', (event, config) => {
    if (config && config.token) {
        const interval = config.refreshInterval || 3600;
        scheduleNextRefresh(interval);
        // Also refresh tasks immediately
        fetchTodaysTasks(config);
    }
});

document.getElementById('settings-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    ipcRenderer.send('open-settings');
});

document.getElementById('reload-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    ipcRenderer.invoke('get-redmine-config').then(config => {
        if (config && config.token) {
            fetchTodaysTasks(config);
            showMessage('Đang cập nhật...');
        } else {
            showMessage('Please configure Redmine first.');
        }
    });
});

// Custom Drag Logic
let isDragging = false;
let startX, startY;

characterContainer.addEventListener('mousedown', (e) => {
    if (e.target.id === 'settings-btn' || e.target.id === 'reload-btn') return; // Don't drag if clicking settings or reload
    isDragging = true;
    startX = e.screenX;
    startY = e.screenY;
});

window.addEventListener('mousemove', (e) => {
    if (isDragging) {
        const deltaX = e.screenX - startX;
        const deltaY = e.screenY - startY;
        ipcRenderer.send('window-move', { x: deltaX, y: deltaY });
        startX = e.screenX;
        startY = e.screenY;
    }
});

window.addEventListener('mouseup', () => {
    isDragging = false;
});
