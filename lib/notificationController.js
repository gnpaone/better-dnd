import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {
    NotificationMode,
    getAvailableModes,
    normalizeMode,
} from '../shared/constants.js';
import { FullscreenHook } from './fullscreenHook.js';
import { NotificationModeIndicator } from './notificationModeToggle.js';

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
        this._setupIdleId = 0;
        this._origDnd = null;
        this._origToggle = null;
        this._indicator = null;
        this._origBannerAlignment = Main.messageTray.bannerAlignment;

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
            () => this._handleMainButtonClick()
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

    _applyMode(mode) {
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

        if (!showBanners) {
            if (currentMode !== NotificationMode.HIDE)
                this._settings.set_string('last-show-mode', currentMode);
            this._writeModeSetting(NotificationMode.HIDE);
            this._maybeDismissActiveBanner();
        } else if (currentMode === NotificationMode.HIDE) {
            let restored = normalizeMode(
                this._settings.get_string('last-show-mode'),
                alwaysFullscreen
            );
            if (restored === NotificationMode.HIDE)
                restored = NotificationMode.SHOW;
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

        if (this._indicator)
            this._indicator.toggle.rebuildMenu();
        Main.messageTray._updateState();
        this._syncUI();
    }

    _handleMainButtonClick() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const currentMode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);
        const clickBehavior = this._settings.get_string('click-behavior');

        if (clickBehavior === 'cycle') {
            const modes = getAvailableModes(alwaysFullscreen);
            const idx = modes.indexOf(currentMode);
            const nextMode = modes[(idx + 1) % modes.length];
            this._setMode(nextMode);
            return;
        }

        if (currentMode === NotificationMode.HIDE) {
            let target = normalizeMode(
                this._settings.get_string('last-show-mode'),
                alwaysFullscreen
            );
            if (target === NotificationMode.HIDE)
                target = NotificationMode.SHOW;
            this._setMode(target);
        } else {
            this._setMode(NotificationMode.HIDE);
        }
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

        this._indicator.toggle.syncState(mode, alwaysFullscreen, highlightMode, showSysSettings);
        this._indicator.syncIndicator(mode, panelIndicatorMode);
    }
}
