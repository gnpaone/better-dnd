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
    { id: 'default', title: N_('Theme / Shell Default') },
    { id: 'start', title: N_('Left') },
    { id: 'center', title: N_('Center') },
    { id: 'end', title: N_('Right') },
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
