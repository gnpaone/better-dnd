import GObject from 'gi://GObject';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {
    MODE_INFO,
    NotificationMode,
    getAvailableModes,
} from '../shared/constants.js';

export const NotificationModeToggle = GObject.registerClass(
    class NotificationModeToggle extends QuickSettings.QuickMenuToggle {
        constructor(extension, settings, onSelectMode, onMainClicked) {
            super({
                title: _('Notifications'),
                menuButtonAccessibleName: _('Open notification mode menu'),
            });

            this._extension = extension;
            this._settings = settings;
            this._onSelectMode = onSelectMode;
            this._modeItems = new Map();

            this.connect('clicked', () => onMainClicked());

            this._modeSection = new PopupMenu.PopupMenuSection();
            this.menu.addMenuItem(this._modeSection);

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
            const shouldEnableMenu = !alwaysFullscreen || allowMenuWithTwo;
            if (!shouldEnableMenu && this.menu.isOpen)
                this.menu.close({ animate: false });
            this.menuEnabled = shouldEnableMenu;
        }

        syncState(mode, alwaysFullscreen, highlightMode, showSysSettings) {
            const info = MODE_INFO[mode] ?? MODE_INFO[NotificationMode.SHOW];

            const subtitle = _(info.subtitle);
            let headerSubtitle = _(info.label);
            if (alwaysFullscreen) {
                headerSubtitle = mode === NotificationMode.HIDE
                    ? _('Hidden on desktop · Shown in fullscreen')
                    : _('Shown on desktop & in fullscreen');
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
            this._extension = null;
            this._settings = null;
            this._onSelectMode = null;

            if (this.menu) {
                this.menu.destroy();
                this.menu = null;
            }

            super.destroy();
        }
    });

export const NotificationModeIndicator = GObject.registerClass(
    class NotificationModeIndicator extends QuickSettings.SystemIndicator {
        constructor(extension, settings, onSelectMode, onMainClicked) {
            super();

            this._indicator = this._addIndicator();
            this.toggle = new NotificationModeToggle(
                extension,
                settings,
                onSelectMode,
                onMainClicked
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
    });
