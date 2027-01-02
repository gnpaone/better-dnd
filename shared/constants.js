const N_ = s => s;

export const NotificationMode = Object.freeze({
    HIDE: 'hide',
    SHOW: 'show',
    FULLSCREEN: 'fullscreen',
});

export const ALL_MODES = Object.freeze([
    NotificationMode.HIDE,
    NotificationMode.SHOW,
    NotificationMode.FULLSCREEN,
]);

export const TWO_MODES = Object.freeze([
    NotificationMode.HIDE,
    NotificationMode.SHOW,
]);

export const MODE_INFO = Object.freeze({
    [NotificationMode.HIDE]: {
        label: N_('Hide Notifications'),
        subtitle: N_('Hidden'),
        iconName: 'notifications-disabled-symbolic',
        description: N_('Suppress notification banners'),
    },
    [NotificationMode.SHOW]: {
        label: N_('Show Notifications'),
        subtitle: N_('Shown'),
        iconName: 'preferences-system-notifications-symbolic',
        description: N_('Show notification banners normally on the desktop'),
    },
    [NotificationMode.FULLSCREEN]: {
        label: N_('Show in Fullscreen'),
        subtitle: N_('Fullscreen'),
        iconName: 'view-fullscreen-symbolic',
        description: N_('Show notification banners even over fullscreen apps'),
    },
});

export const CLICK_BEHAVIOR_OPTIONS = Object.freeze([
    {
        id: 'toggle',
        title: N_('Toggle Modes'),
        subtitle: N_('Switches between Hide Notifications and your last active Show mode'),
    },
    {
        id: 'cycle',
        title: N_('Cycle Modes'),
        subtitle: N_('Cycles through each available notification mode on every click'),
    },
]);

export const HIGHLIGHT_MODE_OPTIONS = Object.freeze([
    {
        id: 'non-default',
        title: N_('Non-default Modes'),
        subtitle: N_('Highlighted in Hide Notifications and Show in Fullscreen'),
    },
    {
        id: 'dnd',
        title: N_('Hide Only'),
        subtitle: N_('Highlighted only when notifications are hidden'),
    },
    {
        id: 'active',
        title: N_('Show Only'),
        subtitle: N_('Highlighted in Show Notifications and Show in Fullscreen'),
    },
]);

export const PANEL_INDICATOR_OPTIONS = Object.freeze([
    {
        id: 'hide-and-fullscreen',
        title: N_('Hidden & Fullscreen Modes'),
        subtitle: N_('Shows muted bell when hidden and fullscreen icon when Show in Fullscreen is active'),
    },
    {
        id: 'dnd-only',
        title: N_('Hidden Mode Only'),
        subtitle: N_('Shows muted bell icon only when Hide Notifications is active'),
    },
    {
        id: 'never',
        title: N_('Never Show Icon'),
        subtitle: N_('Hides the notification status icon from the top bar'),
    },
]);

export const BANNER_ALIGNMENT_OPTIONS = Object.freeze([
    { id: 'default', title: N_('Default') },
    { id: 'start', title: N_('Left') },
    { id: 'center', title: N_('Center') },
    { id: 'end', title: N_('Right') },
]);

export const MAX_TIMER_MINUTES = 6000; // 100 hours

export const TimerBehavior = Object.freeze({
    LAST_USED: 'last-used',
    MANUAL: 'manual',
});

export const TIMER_BEHAVIOR_OPTIONS = Object.freeze([
    {
        id: TimerBehavior.LAST_USED,
        title: N_('Last Used'),
        subtitle: N_('Switches to your last used mode during timer, then reverts'),
    },
    {
        id: TimerBehavior.MANUAL,
        title: N_('Manual'),
        subtitle: N_('Switch to during timer, then revert to after timer ends'),
    },
]);

export const TIMER_ICON_NAMES = Object.freeze([
    'better-dnd-timer-short-symbolic',
    'better-dnd-timer-medium-symbolic',
    'better-dnd-timer-long-symbolic',
    'better-dnd-timer-infinite-symbolic',
]);

/**
 * Resolve available modes given the always-show-fullscreen preference.
 *
 * @param {boolean} alwaysFullscreen
 * @returns {readonly string[]}
 */
export function getAvailableModes(alwaysFullscreen) {
    return alwaysFullscreen ? TWO_MODES : ALL_MODES;
}

/**
 * Normalize a mode string to a valid mode for the current configuration.
 *
 * @param {string} mode
 * @param {boolean} alwaysFullscreen
 * @returns {string}
 */
export function normalizeMode(mode, alwaysFullscreen) {
    if (!ALL_MODES.includes(mode))
        return NotificationMode.SHOW;
    if (alwaysFullscreen && mode === NotificationMode.FULLSCREEN)
        return NotificationMode.SHOW;
    return mode;
}

/**
 * Ensure timer target and after-expiry modes are valid and distinct.
 *
 * @param {string} targetMode
 * @param {string} afterMode
 * @param {boolean} alwaysFullscreen
 * @returns {{ targetMode: string, afterMode: string }}
 */
export function normalizeTimerModes(targetMode, afterMode, alwaysFullscreen) {
    const validModes = getAvailableModes(alwaysFullscreen);
    const normalizedTarget = normalizeMode(targetMode, alwaysFullscreen);
    let normalizedAfter = normalizeMode(afterMode, alwaysFullscreen);

    if (normalizedAfter === normalizedTarget) {
        normalizedAfter = validModes.find(m => m !== normalizedTarget) ??
            NotificationMode.SHOW;
    }

    return {
        targetMode: normalizedTarget,
        afterMode: normalizedAfter,
    };
}

/**
 * Format remaining seconds as MM:SS or HH:MM:SS.
 *
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatCountdown(totalSeconds) {
    const clamped = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(clamped / 3600);
    const minutes = Math.floor((clamped % 3600) / 60);
    const seconds = clamped % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    if (hours > 0)
        return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
    return `${mm}:${ss}`;
}

/**
 * Format a duration in seconds into a concise readable label.
 *
 * @param {number} durationSeconds
 * @param {Function} translate
 * @returns {string}
 */
export function formatDurationLabel(durationSeconds, translate = s => s) {
    if (!durationSeconds || durationSeconds <= 0)
        return translate(N_('Infinite'));

    const hours = Math.floor(durationSeconds / 3600);
    const minutes = Math.floor((durationSeconds % 3600) / 60);
    const parts = [];

    if (hours === 1)
        parts.push(translate(N_('1 hour')));
    else if (hours > 1)
        parts.push(`${hours} ${translate(N_('hours'))}`);

    if (minutes === 1)
        parts.push(translate(N_('1 minute')));
    else if (minutes > 1)
        parts.push(`${minutes} ${translate(N_('minutes'))}`);

    if (parts.length === 0)
        parts.push(`${durationSeconds}s`);

    return parts.join(' ');
}
