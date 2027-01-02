import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {
    NotificationMode,
    TimerBehavior,
    getAvailableModes,
    normalizeMode,
    normalizeTimerModes,
} from '../shared/constants.js';
import { FullscreenHook } from './fullscreenHook.js';
import { NotificationModeIndicator } from './notificationModeToggle.js';
import { TimerManager } from './timerManager.js';

const NOTIFICATIONS_SCHEMA = 'org.gnome.desktop.notifications';
const SHOW_BANNERS_KEY = 'show-banners';
const TOGGLE_SHORTCUT_KEY = 'toggle-shortcut';

const ALIGNMENT_MAP = {
    start: Clutter.ActorAlign.START,
    center: Clutter.ActorAlign.CENTER,
    end: Clutter.ActorAlign.END,
};

export class NotificationModeController {
    constructor(extension, settings) {
        this._extension = extension;
        this._settings = settings;
        this._notifSettings = new Gio.Settings({ schema_id: NOTIFICATIONS_SCHEMA });
        this._syncingBannerSetting = false;
        this._syncingExtensionSetting = false;
        this._syncingActiveDuration = false;
        this._setupIdleId = 0;
        this._origDnd = null;
        this._origToggle = null;
        this._indicator = null;
        this._origBannerAlignment = Main.messageTray.bannerAlignment;
        this._previousMode = null;
        this._timerRevertMode = null;
        this._timerManager = new TimerManager();
        this._fullscreenHook = new FullscreenHook(this._settings);
        this._fullscreenHook.install();
        this._applyBannerAlignment();

        this._settings.connectObject(
            'changed::mode', () => {
                if (this._syncingExtensionSetting)
                    return;
                this._applyModeFromExtensionSetting();
            },
            'changed::always-show-fullscreen', () => this._onAlwaysFullscreenChanged(),
            'changed::show-menu-when-two-modes', () => {
                if (this._indicator)
                    this._indicator.toggle.rebuildMenu();
                this._syncUI();
            },
            'changed::highlight-mode', () => this._syncUI(),
            'changed::panel-indicator-mode', () => this._syncUI(),
            'changed::show-system-settings-action', () => this._syncUI(),
            'changed::banner-alignment', () => this._applyBannerAlignment(),
            'changed::timer-enabled', () => this._onTimerEnabledChanged(),
            'changed::timer-behavior', () => this._onTimerBehaviorChanged(),
            'changed::timer-duration-list', () => this._onTimerDurationListChanged(),
            'changed::timer-active-duration', () => {
                if (this._syncingActiveDuration)
                    return;
                this._selectTimer(this._settings.get_int('timer-active-duration'));
            },
            this
        );

        this._notifSettings.connectObject(
            `changed::${SHOW_BANNERS_KEY}`, () => {
                if (this._syncingBannerSetting)
                    return;
                this._onExternalShowBannersChanged();
            },
            this
        );

        Main.sessionMode.connectObject('updated', () => this._syncUI(), this);

        Main.wm.addKeybinding(
            TOGGLE_SHORTCUT_KEY,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.ALL,
            () => this._handleMainButtonClick()
        );

        this._reconcileInitialState();
        this._waitForQuickSettingsAndSetup();
    }

    destroy() {
        if (this._setupIdleId) {
            GLib.Source.remove(this._setupIdleId);
            this._setupIdleId = 0;
        }

        Main.wm.removeKeybinding(TOGGLE_SHORTCUT_KEY);
        Main.sessionMode.disconnectObject(this);
        this._settings.disconnectObject(this);
        this._notifSettings.disconnectObject(this);

        this._timerManager.destroy();
        this._timerManager = null;
        this._timerRevertMode = null;
        this._previousMode = null;
        this._writeActiveDuration(0);

        this._fullscreenHook.destroy();
        this._fullscreenHook = null;

        this._restoreBannerAlignment();
        this._teardownQuickSettings();

        this._notifSettings = null;
        this._settings = null;
        this._extension = null;
    }

    _waitForQuickSettingsAndSetup() {
        if (this._trySetupQuickSettings())
            return;

        if (this._setupIdleId) {
            GLib.Source.remove(this._setupIdleId);
            this._setupIdleId = 0;
        }
        this._setupIdleId = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            if (this._trySetupQuickSettings()) {
                this._setupIdleId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _trySetupQuickSettings() {
        const qs = Main.panel.statusArea.quickSettings;
        const origDnd = qs?._doNotDisturb;
        const origToggle = origDnd?.quickSettingsItems[0];
        if (!qs || !origDnd || !origToggle)
            return false;

        this._origDnd = origDnd;
        this._origToggle = origToggle;

        this._origDnd.connectObject('notify::visible', () => {
            if (this._origDnd.visible)
                this._origDnd.visible = false;
        }, this);
        this._origToggle.connectObject('notify::visible', () => {
            if (this._origToggle.visible)
                this._origToggle.visible = false;
        }, this);

        this._origDnd.visible = false;
        this._origToggle.visible = false;

        this._indicator = new NotificationModeIndicator(
            this._extension,
            this._settings,
            mode => this._setMode(mode),
            () => this._handleMainButtonClick(),
            duration => this._selectTimer(duration)
        );

        qs._indicators.insert_child_below(this._indicator, this._origDnd);
        qs.menu.insertItemBefore(this._indicator.toggle, this._origToggle);

        this._syncUI();
        return true;
    }

    _teardownQuickSettings() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        if (this._origToggle) {
            this._origToggle.disconnectObject(this);
            this._origToggle.visible = true;
            this._origToggle = null;
        }

        if (this._origDnd) {
            this._origDnd.disconnectObject(this);
            this._origDnd._syncIndicatorsVisible();
            this._origDnd = null;
        }
    }

    _reconcileInitialState() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const showBanners = this._notifSettings.get_boolean(SHOW_BANNERS_KEY);
        let mode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);

        if (!showBanners) {
            mode = NotificationMode.HIDE;
        } else if (mode === NotificationMode.HIDE) {
            mode = normalizeMode(this._settings.get_string('last-show-mode'), alwaysFullscreen);
            if (mode === NotificationMode.HIDE)
                mode = NotificationMode.SHOW;
        }

        this._writeModeSetting(mode);
        if (mode !== NotificationMode.HIDE)
            this._settings.set_string('last-show-mode', mode);

        this._normalizeTimerModeSettings();
        this._writeActiveDuration(0);

        Main.messageTray._updateState();
    }

    _writeModeSetting(mode) {
        if (this._settings.get_string('mode') === mode)
            return;

        this._syncingExtensionSetting = true;
        try {
            this._settings.set_string('mode', mode);
        } finally {
            this._syncingExtensionSetting = false;
        }
    }

    _writeShowBanners(showBanners) {
        if (this._notifSettings.get_boolean(SHOW_BANNERS_KEY) === showBanners)
            return;

        this._syncingBannerSetting = true;
        try {
            this._notifSettings.set_boolean(SHOW_BANNERS_KEY, showBanners);
        } finally {
            this._syncingBannerSetting = false;
        }
    }

    _writeActiveDuration(duration) {
        if (this._settings.get_int('timer-active-duration') === duration)
            return;

        this._syncingActiveDuration = true;
        try {
            this._settings.set_int('timer-active-duration', duration);
        } finally {
            this._syncingActiveDuration = false;
        }
    }

    _normalizeTimerModeSettings() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const rawTarget = this._settings.get_string('timer-target-mode');
        const rawAfter = this._settings.get_string('timer-after-mode');
        const { targetMode, afterMode } = normalizeTimerModes(rawTarget, rawAfter, alwaysFullscreen);

        if (rawTarget !== targetMode)
            this._settings.set_string('timer-target-mode', targetMode);
        if (rawAfter !== afterMode)
            this._settings.set_string('timer-after-mode', afterMode);

        return { targetMode, afterMode };
    }

    _getNextButtonMode(currentMode) {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const clickBehavior = this._settings.get_string('click-behavior');

        if (clickBehavior === 'cycle') {
            const modes = getAvailableModes(alwaysFullscreen);
            const idx = modes.indexOf(currentMode);
            return modes[(idx + 1) % modes.length];
        }

        if (currentMode === NotificationMode.HIDE) {
            const target = normalizeMode(
                this._settings.get_string('last-show-mode'),
                alwaysFullscreen
            );
            return target === NotificationMode.HIDE ? NotificationMode.SHOW : target;
        }

        return NotificationMode.HIDE;
    }

    _cancelTimer() {
        if (this._timerManager.isRunning || this._settings.get_int('timer-active-duration') !== 0) {
            this._timerManager.stop();
            this._timerRevertMode = null;
            this._writeActiveDuration(0);
        }
    }

    _selectTimer(duration) {
        if (!this._settings.get_boolean('timer-enabled') || duration <= 0) {
            this._cancelTimer();
            this._syncUI();
            return;
        }

        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const behavior = this._settings.get_string('timer-behavior');
        let targetMode;

        if (behavior === TimerBehavior.LAST_USED) {
            const currentMode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);
            if (this._timerManager.isRunning && this._timerRevertMode !== null) {
                targetMode = currentMode;
            } else {
                this._timerRevertMode = currentMode;
                const prev = this._previousMode !== null
                    ? normalizeMode(this._previousMode, alwaysFullscreen)
                    : null;

                if (prev !== null && prev !== currentMode) {
                    targetMode = prev;
                } else {
                    targetMode = this._getNextButtonMode(currentMode);
                    if (this._previousMode === null)
                        this._previousMode = targetMode;
                }
            }
        } else {
            this._timerRevertMode = null;
            ({ targetMode } = this._normalizeTimerModeSettings());
        }

        this._writeActiveDuration(duration);
        this._applyMode(targetMode, { preserveTimer: true, recordPrevious: false });
        this._timerManager.start(
            duration,
            () => this._syncUI(),
            () => this._onTimerExpired()
        );
        this._syncUI();
    }

    _onTimerExpired() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const behavior = this._settings.get_string('timer-behavior');
        let revertMode;

        if (behavior === TimerBehavior.LAST_USED && this._timerRevertMode !== null) {
            revertMode = normalizeMode(this._timerRevertMode, alwaysFullscreen);
        } else {
            ({ afterMode: revertMode } = this._normalizeTimerModeSettings());
        }

        this._timerRevertMode = null;
        this._writeActiveDuration(0);
        this._applyMode(revertMode, { recordPrevious: false });
    }

    _onTimerEnabledChanged() {
        if (!this._settings.get_boolean('timer-enabled'))
            this._cancelTimer();
        if (this._indicator)
            this._indicator.toggle.rebuildMenu();
        this._syncUI();
    }

    _onTimerBehaviorChanged() {
        if (this._settings.get_string('timer-behavior') !== TimerBehavior.LAST_USED)
            this._timerRevertMode = null;
    }

    _onTimerDurationListChanged() {
        const durations = this._settings.get_value('timer-duration-list').deepUnpack();
        const active = this._timerManager.activeDuration;
        if (active > 0 && !durations.slice(0, 3).includes(active))
            this._cancelTimer();
        if (this._indicator)
            this._indicator.toggle.rebuildTimerButtons();
        this._syncUI();
    }

    _setMode(requestedMode) {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const mode = normalizeMode(requestedMode, alwaysFullscreen);
        this._applyMode(mode);
    }

    _applyModeFromExtensionSetting() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const rawMode = this._settings.get_string('mode');
        const mode = normalizeMode(rawMode, alwaysFullscreen);
        this._applyMode(mode);
    }

    _applyMode(mode, { preserveTimer = false, recordPrevious = true } = {}) {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const prevMode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);

        if (recordPrevious && prevMode !== mode)
            this._previousMode = prevMode;

        if (!preserveTimer)
            this._cancelTimer();

        if (mode !== NotificationMode.HIDE)
            this._settings.set_string('last-show-mode', mode);

        this._writeModeSetting(mode);
        this._writeShowBanners(mode !== NotificationMode.HIDE);

        if (mode === NotificationMode.HIDE)
            this._maybeDismissActiveBanner();

        Main.messageTray._updateState();
        this._syncUI();
    }

    _onExternalShowBannersChanged() {
        const showBanners = this._notifSettings.get_boolean(SHOW_BANNERS_KEY);
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const currentMode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);

        this._cancelTimer();

        if (!showBanners) {
            if (currentMode !== NotificationMode.HIDE) {
                this._previousMode = currentMode;
                this._settings.set_string('last-show-mode', currentMode);
            }
            this._writeModeSetting(NotificationMode.HIDE);
            this._maybeDismissActiveBanner();
        } else if (currentMode === NotificationMode.HIDE) {
            let restored = normalizeMode(
                this._settings.get_string('last-show-mode'),
                alwaysFullscreen
            );
            if (restored === NotificationMode.HIDE)
                restored = NotificationMode.SHOW;
            if (restored !== NotificationMode.HIDE)
                this._previousMode = NotificationMode.HIDE;
            this._writeModeSetting(restored);
        }

        Main.messageTray._updateState();
        this._syncUI();
    }

    _onAlwaysFullscreenChanged() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const currentMode = this._settings.get_string('mode');

        if (alwaysFullscreen && currentMode === NotificationMode.FULLSCREEN)
            this._writeModeSetting(NotificationMode.SHOW);

        const lastShow = this._settings.get_string('last-show-mode');
        if (alwaysFullscreen && lastShow === NotificationMode.FULLSCREEN)
            this._settings.set_string('last-show-mode', NotificationMode.SHOW);

        if (alwaysFullscreen && this._previousMode === NotificationMode.FULLSCREEN)
            this._previousMode = NotificationMode.SHOW;

        if (alwaysFullscreen && this._timerRevertMode === NotificationMode.FULLSCREEN)
            this._timerRevertMode = NotificationMode.SHOW;

        this._normalizeTimerModeSettings();

        if (this._indicator)
            this._indicator.toggle.rebuildMenu();
        Main.messageTray._updateState();
        this._syncUI();
    }

    _handleMainButtonClick() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const currentMode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);
        this._setMode(this._getNextButtonMode(currentMode));
    }

    _maybeDismissActiveBanner() {
        if (!this._settings.get_boolean('dismiss-banner-on-hide'))
            return;

        if (this._fullscreenHook.shouldBypassDndInFullscreen())
            return;

        const tray = Main.messageTray;
        if (!tray._notification)
            return;

        if (tray._notification.urgency !== MessageTray.Urgency.CRITICAL)
            tray._expireNotification();
    }

    _applyBannerAlignment() {
        const alignKey = this._settings.get_string('banner-alignment');
        Main.messageTray.bannerAlignment =
            ALIGNMENT_MAP[alignKey] ?? this._origBannerAlignment;
    }

    _restoreBannerAlignment() {
        Main.messageTray.bannerAlignment = this._origBannerAlignment;
    }

    _syncUI() {
        if (!this._indicator)
            return;

        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const mode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);
        const highlightMode = this._settings.get_string('highlight-mode');
        const panelIndicatorMode = this._settings.get_string('panel-indicator-mode');
        const showSysSettings = this._settings.get_boolean('show-system-settings-action');

        const timerState = {
            enabled: this._settings.get_boolean('timer-enabled'),
            activeDuration: this._settings.get_int('timer-active-duration'),
            remainingSeconds: this._timerManager.remainingSeconds,
        };

        this._indicator.toggle.syncState(
            mode,
            alwaysFullscreen,
            highlightMode,
            showSysSettings,
            timerState
        );
        this._indicator.syncIndicator(mode, panelIndicatorMode);
    }
}
