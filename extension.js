import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { NotificationModeController } from './lib/notificationController.js';

export default class BetterDndExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._controller = new NotificationModeController(this, this._settings);
    }

    disable() {
        this._controller.destroy();
        this._controller = null;
        this._settings = null;
    }
}
