import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {
    MODE_INFO,
    NotificationMode,
    TIMER_ICON_NAMES,
    formatCountdown,
    formatDurationLabel,
    getAvailableModes,
} from '../shared/constants.js';

export class NotificationModeToggle extends QuickSettings.QuickMenuToggle {
    static {
        GObject.registerClass(this);
    }

    constructor(extension, settings, onSelectMode, onMainClicked, onSelectTimer) {
        super({
            title: _('Notifications'),
            menuButtonAccessibleName: _('Open notification mode menu'),
        });

        this._extension = extension;
        this._settings = settings;
        this._onSelectMode = onSelectMode;
        this._onSelectTimer = onSelectTimer;
        this._modeItems = new Map();
        this._timerButtons = [];
        this._activeTimerSlot = -1;
        this._hoveredDuration = null;
        this._lastRemainingSeconds = 0;

        this.connect('clicked', () => onMainClicked());

        this._modeSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._modeSection);

        this._timerSeparator = new PopupMenu.PopupSeparatorMenuItem();
        this.menu.addMenuItem(this._timerSeparator);

        this._timerSection = new PopupMenu.PopupMenuSection();
        this._timerMenuItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });
        const timerContainer = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            style_class: 'better-dnd-timer-container',
        });
        this._timerButtonsBox = new St.BoxLayout({
            x_expand: true,
            style_class: 'better-dnd-timer-row',
        });
        this._timerCaption = new St.Label({
            text: _('Infinite'),
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            style_class: 'better-dnd-timer-caption',
        });
        timerContainer.add_child(this._timerButtonsBox);
        timerContainer.add_child(this._timerCaption);
        this._timerMenuItem.add_child(timerContainer);
        this._timerSection.addMenuItem(this._timerMenuItem);
        this.menu.addMenuItem(this._timerSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._extSettingsItem = this.menu.addAction(
            _('Better DND Settings'),
            () => {
                Main.overview.hide();
                Main.panel.closeQuickSettings();
                this._extension.openPreferences();
            }
        );

        this._sysSettingsItem = this.menu.addSettingsAction(
            _('System Notification Settings'),
            'gnome-notifications-panel.desktop'
        );

        this.rebuildMenu();
        this.rebuildTimerButtons();
    }

    _getTimerIcon(iconName) {
        const iconPath = `${this._extension.path}/icons/${iconName}.svg`;
        return Gio.icon_new_for_string(iconPath);
    }

    rebuildMenu() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        const modes = getAvailableModes(alwaysFullscreen);

        this._modeSection.removeAll();
        this._modeItems.clear();

        for (const modeId of modes) {
            const info = MODE_INFO[modeId];
            const item = new PopupMenu.PopupImageMenuItem(_(info.label), info.iconName);
            item.connect('activate', () => this._onSelectMode(modeId));
            this._modeItems.set(modeId, item);
            this._modeSection.addMenuItem(item);
        }

        const allowMenuWithTwo = this._settings.get_boolean('show-menu-when-two-modes');
        const timerEnabled = this._settings.get_boolean('timer-enabled');
        const shouldEnableMenu = !alwaysFullscreen || allowMenuWithTwo || timerEnabled;
        if (!shouldEnableMenu && this.menu.isOpen)
            this.menu.close({ animate: false });
        this.menuEnabled = shouldEnableMenu;
    }

    rebuildTimerButtons() {
        this._timerButtonsBox.destroy_all_children();
        this._timerButtons = [];
        this._hoveredDuration = null;

        const durations = this._settings.get_value('timer-duration-list').deepUnpack();
        const entries = [...durations.slice(0, 3), 0];

        for (const [index, duration] of entries.entries()) {
            const label = formatDurationLabel(duration, _);
            const icon = new St.Icon({
                gicon: this._getTimerIcon(TIMER_ICON_NAMES[index]),
                style_class: 'quick-toggle-icon',
            });
            const button = new St.Button({
                child: icon,
                x_expand: true,
                can_focus: true,
                track_hover: true,
                accessible_name: label,
                style_class: 'quick-toggle button better-dnd-timer-button',
            });

            button.connect('clicked', () => {
                this._activeTimerSlot = duration > 0 ? index : -1;
                this._onSelectTimer(duration);
                this.menu.close();
            });
            button.connect('notify::hover', () => {
                this._hoveredDuration = button.hover ? duration : null;
                this._updateTimerCaption();
            });

            this._timerButtons.push({ index, duration, button });
            this._timerButtonsBox.add_child(button);
        }
    }

    _updateTimerCaption() {
        if (this._hoveredDuration !== null) {
            this._timerCaption.text = formatDurationLabel(this._hoveredDuration, _);
            return;
        }

        if (this._lastRemainingSeconds > 0) {
            this._timerCaption.text = formatCountdown(this._lastRemainingSeconds);
            return;
        }

        this._timerCaption.text = _('No timer (Infinite)');
    }

    syncState(mode, alwaysFullscreen, highlightMode, showSysSettings, timerState) {
        const info = MODE_INFO[mode] ?? MODE_INFO[NotificationMode.SHOW];
        const { enabled: timerEnabled, activeDuration, remainingSeconds } = timerState;
        this._lastRemainingSeconds = remainingSeconds;

        let subtitle = _(info.subtitle);
        let headerSubtitle = _(info.label);
        if (alwaysFullscreen) {
            headerSubtitle = mode === NotificationMode.HIDE
                ? _('Hidden on desktop · Shown in fullscreen')
                : _('Shown on desktop & in fullscreen');
        }

        if (timerEnabled && remainingSeconds > 0) {
            const countdown = formatCountdown(remainingSeconds);
            subtitle = `${_(info.subtitle)} (${countdown})`;
            headerSubtitle = `${headerSubtitle} · ${countdown}`;
        }

        this.set({
            subtitle,
            iconName: info.iconName,
        });

        this.menu.setHeader(info.iconName, _('Notifications'), headerSubtitle);

        for (const [modeId, item] of this._modeItems) {
            item.setOrnament(modeId === mode
                ? PopupMenu.Ornament.CHECK
                : PopupMenu.Ornament.NONE);
        }

        this._timerSeparator.visible = timerEnabled;
        this._timerMenuItem.visible = timerEnabled;

        if (activeDuration === 0)
            this._activeTimerSlot = -1;
        const matchedSlot = this._activeTimerSlot >= 0 &&
            this._timerButtons[this._activeTimerSlot]?.duration === activeDuration
            ? this._activeTimerSlot
            : this._timerButtons.findIndex(entry => entry.duration === activeDuration);

        for (const { index, button } of this._timerButtons)
            button.checked = index === matchedSlot;
        this._updateTimerCaption();

        if (highlightMode === 'dnd')
            this.checked = mode === NotificationMode.HIDE;
        else if (highlightMode === 'active')
            this.checked = mode !== NotificationMode.HIDE;
        else
            this.checked = mode !== NotificationMode.SHOW;

        this._sysSettingsItem.visible = showSysSettings && Main.sessionMode.allowSettings;
    }

    destroy() {
        this._modeItems.clear();
        this._modeItems = null;
        this._timerButtons = [];
        this._extension = null;
        this._settings = null;
        this._onSelectMode = null;
        this._onSelectTimer = null;

        if (this.menu) {
            this.menu.destroy();
            this.menu = null;
        }

        super.destroy();
    }
}

export class NotificationModeIndicator extends QuickSettings.SystemIndicator {
    static {
        GObject.registerClass(this);
    }

    constructor(extension, settings, onSelectMode, onMainClicked, onSelectTimer) {
        super();

        this._indicator = this._addIndicator();
        this.toggle = new NotificationModeToggle(
            extension,
            settings,
            onSelectMode,
            onMainClicked,
            onSelectTimer
        );

        this.quickSettingsItems.push(this.toggle);
    }

    syncIndicator(mode, panelIndicatorMode) {
        if (panelIndicatorMode === 'never') {
            this._indicator.visible = false;
            return;
        }

        if (mode === NotificationMode.HIDE) {
            this._indicator.icon_name = MODE_INFO[NotificationMode.HIDE].iconName;
            this._indicator.visible = true;
        } else if (
            panelIndicatorMode === 'hide-and-fullscreen' &&
            mode === NotificationMode.FULLSCREEN
        ) {
            this._indicator.icon_name = MODE_INFO[NotificationMode.FULLSCREEN].iconName;
            this._indicator.visible = true;
        } else {
            this._indicator.visible = false;
        }
    }

    destroy() {
        this.quickSettingsItems.forEach(item => item.destroy());
        this.quickSettingsItems = [];
        this.toggle = null;
        this._indicator = null;
        super.destroy();
    }
}
