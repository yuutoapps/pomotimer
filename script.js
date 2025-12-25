const STORAGE_KEYS = {
    settings: 'pomodoro_settings',
    logs: 'pomodoro_logs',
};

const DEFAULT_SETTINGS = {
    taskName: '',
    durations: {
        pomodoro: 25,
        short: 5,
        long: 15,
    },
};

const roundsPerCycle = 4;

const storageAvailable = (() => {
    try {
        const testKey = '__pomodoro_test__';
        localStorage.setItem(testKey, '1');
        localStorage.removeItem(testKey);
        return true;
    } catch (error) {
        console.warn('ローカル保存がサポートされていません。', error);
        return false;
    }
})();

const storage = {
    load(key, fallback) {
        if (!storageAvailable) return fallback;
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (error) {
            console.warn('設定の読み込みに失敗しました。', error);
            return fallback;
        }
    },
    save(key, value) {
        if (!storageAvailable) return;
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (error) {
            console.warn('設定の保存に失敗しました。', error);
        }
    },
    remove(key) {
        if (!storageAvailable) return;
        localStorage.removeItem(key);
    },
};

const elements = {
    timeDisplay: document.getElementById('time-display'),
    sessionCount: document.getElementById('session-count'),
    roundsLeft: document.getElementById('rounds-left'),
    startPause: document.getElementById('start-pause'),
    reset: document.getElementById('reset'),
    skip: document.getElementById('skip'),
    modeButtons: document.querySelectorAll('.mode-btn'),
    taskName: document.getElementById('task-name'),
    timeInputs: {
        pomodoro: document.getElementById('pomodoro-length'),
        short: document.getElementById('short-length'),
        long: document.getElementById('long-length'),
    },
    workLog: document.getElementById('work-log'),
    clearLog: document.getElementById('clear-log'),
    dailyGraph: document.getElementById('daily-graph'),
    weeklyGraph: document.getElementById('weekly-graph'),
};

const getDateKey = (date) => {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy.toISOString().slice(0, 10);
};

const getWeekStart = (date) => {
    const copy = new Date(date);
    const day = (copy.getDay() + 6) % 7; // Monday start
    copy.setHours(0, 0, 0, 0);
    copy.setDate(copy.getDate() - day);
    return copy;
};

const getWeekStartKey = (date) => getDateKey(getWeekStart(date));

const sanitizeDurations = (durations = {}) => {
    const clamp = (value, min, max, fallback) => {
        const num = Number(value);
        if (!Number.isFinite(num)) return fallback;
        return Math.min(Math.max(num, min), max);
    };
    return {
        pomodoro: clamp(durations.pomodoro, 1, 180, DEFAULT_SETTINGS.durations.pomodoro),
        short: clamp(durations.short, 1, 120, DEFAULT_SETTINGS.durations.short),
        long: clamp(durations.long, 1, 180, DEFAULT_SETTINGS.durations.long),
    };
};

const loadSettings = () => {
    const stored = storage.load(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
    return {
        taskName: stored?.taskName || DEFAULT_SETTINGS.taskName,
        durations: sanitizeDurations(stored?.durations || DEFAULT_SETTINGS.durations),
    };
};

const userSettings = loadSettings();

const state = {
    mode: 'pomodoro',
    remaining: userSettings.durations.pomodoro * 60,
    timerId: null,
    isRunning: false,
    completedPomodoros: 0,
    currentTask: userSettings.taskName,
    durations: { ...userSettings.durations },
    sessionTotalSeconds: userSettings.durations.pomodoro * 60,
};

let logs = storage.load(STORAGE_KEYS.logs, []);

const saveSettings = () => {
    storage.save(STORAGE_KEYS.settings, {
        taskName: state.currentTask,
        durations: state.durations,
    });
};

const saveLogs = () => {
    storage.save(STORAGE_KEYS.logs, logs);
};

const minutesToSeconds = (minutes) => Math.round(Number(minutes) * 60);

const formatTime = (seconds) => {
    const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
};

const updateDisplay = () => {
    elements.timeDisplay.textContent = formatTime(state.remaining);
    const nextSession = state.completedPomodoros + 1;
    const remainder = state.completedPomodoros % roundsPerCycle;
    const rounds = remainder === 0 ? roundsPerCycle : roundsPerCycle - remainder;
    elements.sessionCount.textContent = nextSession;
    elements.roundsLeft.textContent = rounds;
};

const highlightModeButton = (mode) => {
    elements.modeButtons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
};

const setMode = (mode) => {
    state.mode = mode;
    state.remaining = minutesToSeconds(state.durations[mode]);
    state.sessionTotalSeconds = state.remaining;
    stopTimer();
    updateStartButton(false);
    highlightModeButton(mode);
    updateDisplay();
};

const stopTimer = () => {
    if (state.timerId) {
        clearInterval(state.timerId);
        state.timerId = null;
    }
    state.isRunning = false;
};

const updateStartButton = (running = state.isRunning) => {
    state.isRunning = running;
    elements.startPause.textContent = running ? '一時停止' : 'スタート';
};

const tick = () => {
    if (state.remaining > 0) {
        state.remaining -= 1;
        updateDisplay();
        return;
    }
    stopTimer();
    handleSessionEnd();
};

const logFocusSession = () => {
    const totalSeconds = state.sessionTotalSeconds || minutesToSeconds(state.durations.pomodoro);
    const elapsedSeconds = Math.max(totalSeconds - state.remaining, 0);
    const minutesFloat = elapsedSeconds / 60;
    if (minutesFloat <= 0) return;
    const minutes = minutesFloat < 1 ? 1 : Math.round(minutesFloat);
    const now = new Date();
    const entry = {
        id: Date.now(),
        task: state.currentTask?.trim() || 'タスク未設定',
        minutes,
        timestamp: now.toISOString(),
        dateKey: getDateKey(now),
        weekKey: getWeekStartKey(now),
    };
    logs = [entry, ...logs].slice(0, 200);
    saveLogs();
    renderLog();
    renderGraphs();
};

const handleSessionEnd = () => {
    if (state.mode === 'pomodoro') {
        state.completedPomodoros += 1;
        logFocusSession();
        const needsLongBreak = state.completedPomodoros % roundsPerCycle === 0;
        setMode(needsLongBreak ? 'long' : 'short');
    } else {
        setMode('pomodoro');
    }
};

const toggleTimer = () => {
    if (state.isRunning) {
        stopTimer();
        updateStartButton(false);
        return;
    }
    state.timerId = setInterval(tick, 1000);
    updateStartButton(true);
};

const resetTimer = () => {
    stopTimer();
    state.completedPomodoros = 0;
    setMode('pomodoro');
};

const skipSession = () => {
    stopTimer();
    updateStartButton(false);
    handleSessionEnd();
};

const handleDurationChange = (mode, value) => {
    const sanitized = sanitizeDurations({ [mode]: value })[mode];
    state.durations[mode] = sanitized;
    saveSettings();
    if (!state.isRunning && state.mode === mode) {
        state.remaining = minutesToSeconds(sanitized);
        state.sessionTotalSeconds = state.remaining;
        updateDisplay();
    }
    elements.timeInputs[mode].value = sanitized;
};

const renderLog = () => {
    const container = elements.workLog;
    container.innerHTML = '';

    if (!logs.length) {
        const empty = document.createElement('li');
        empty.textContent = 'まだ記録がありません。';
        container.appendChild(empty);
        elements.clearLog.disabled = true;
        return;
    }

    elements.clearLog.disabled = false;
    const recent = logs.slice(0, 10);
    const fragment = document.createDocumentFragment();

    recent.forEach((entry) => {
        const date = new Date(entry.timestamp);
        const label = `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
        const li = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = entry.task;
        const meta = document.createElement('span');
        meta.textContent = `${label} ・ ${entry.minutes}分`;
        li.appendChild(title);
        li.appendChild(meta);
        fragment.appendChild(li);
    });

    container.appendChild(fragment);
};

const renderGraph = (container, data) => {
    container.innerHTML = '';
    const maxValue = Math.max(...data.map((item) => item.minutes), 0);

    data.forEach((item) => {
        const wrapper = document.createElement('div');
        wrapper.className = 'graph-item';

        const bar = document.createElement('div');
        bar.className = 'bar';
        const height = maxValue === 0 ? 0 : (item.minutes / maxValue) * 100;
        bar.style.height = `${height}%`;
        if (item.minutes > 0) {
            const value = document.createElement('span');
            value.textContent = item.minutes;
            bar.appendChild(value);
        }

        const label = document.createElement('div');
        label.className = 'label';
        label.textContent = item.label;

        wrapper.appendChild(bar);
        wrapper.appendChild(label);
        container.appendChild(wrapper);
    });
};

const buildDailyData = () => {
    const today = new Date();
    const data = [];
    for (let i = 6; i >= 0; i -= 1) {
        const target = new Date(today);
        target.setDate(today.getDate() - i);
        const key = getDateKey(target);
        const total = logs
            .filter((entry) => entry.dateKey === key)
            .reduce((sum, entry) => sum + entry.minutes, 0);
        data.push({ label: `${target.getMonth() + 1}/${target.getDate()}`, minutes: total });
    }
    return data;
};

const buildWeeklyData = () => {
    const currentWeek = getWeekStart(new Date());
    const data = [];
    for (let i = 3; i >= 0; i -= 1) {
        const target = new Date(currentWeek);
        target.setDate(target.getDate() - i * 7);
        const key = getWeekStartKey(target);
        const total = logs.reduce((sum, entry) => {
            const entryWeekKey = entry.weekKey || getWeekStartKey(new Date(entry.timestamp));
            return entryWeekKey === key ? sum + entry.minutes : sum;
        }, 0);
        data.push({ label: `${target.getMonth() + 1}/${target.getDate()}`, minutes: total });
    }
    return data;
};

const renderGraphs = () => {
    renderGraph(elements.dailyGraph, buildDailyData());
    renderGraph(elements.weeklyGraph, buildWeeklyData());
};

const attachEventListeners = () => {
    elements.startPause.addEventListener('click', toggleTimer);
    elements.reset.addEventListener('click', resetTimer);
    elements.skip.addEventListener('click', skipSession);

    elements.modeButtons.forEach((button) => {
        button.addEventListener('click', () => {
            const selectedMode = button.dataset.mode;
            if (selectedMode !== state.mode) {
                setMode(selectedMode);
            }
        });
    });

    elements.taskName.value = state.currentTask;
    elements.taskName.addEventListener('input', (event) => {
        state.currentTask = event.target.value;
        saveSettings();
    });

    Object.entries(elements.timeInputs).forEach(([mode, input]) => {
        input.value = state.durations[mode];
        input.addEventListener('change', (event) => handleDurationChange(mode, event.target.value));
    });

    elements.clearLog.addEventListener('click', () => {
        if (!logs.length) return;
        const confirmed = window.confirm('作業記録をすべて削除しますか？');
        if (!confirmed) return;
        logs = [];
        saveLogs();
        renderLog();
        renderGraphs();
    });
};

const initialize = () => {
    attachEventListeners();
    highlightModeButton(state.mode);
    updateDisplay();
    renderLog();
    renderGraphs();
};

initialize();
