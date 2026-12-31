import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import { NotificationMode, normalizeMode } from '../shared/constants.js';

const SHOW_BANNERS_KEY = 'show-banners';

export class FullscreenHook {
    constructor(settings) {
        this._settings = settings;
        this._origUpdateState = null;
        this._wrappedUpdateState = null;
        this._hadOwnUpdateState = false;
        this._policyHooks = [];
    }

    install() {
        this._installMessageTrayHook();
        this._installPolicyHooks();
    }

    destroy() {
        this._restorePolicyHooks();
        this._restoreMessageTrayHook();
        this._settings = null;
    }

    shouldBypassDndInFullscreen() {
        if (!this._settings.get_boolean('always-show-fullscreen'))
            return false;
        return Boolean(Main.layoutManager.primaryMonitor?.inFullscreen);
    }

    _shouldAllowFullscreen() {
        const alwaysFullscreen = this._settings.get_boolean('always-show-fullscreen');
        if (alwaysFullscreen)
            return true;

        const mode = normalizeMode(this._settings.get_string('mode'), alwaysFullscreen);
        return mode === NotificationMode.FULLSCREEN;
    }

    _installMessageTrayHook() {
        const tray = Main.messageTray;
        if (this._wrappedUpdateState)
            return;

        this._hadOwnUpdateState = Object.prototype.hasOwnProperty.call(tray, '_updateState');
        this._origUpdateState = tray._updateState;

        const hook = this;
        this._wrappedUpdateState = function (...args) {
            if (!hook._shouldAllowFullscreen())
                return hook._origUpdateState.apply(this, args);

            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor)
                return hook._origUpdateState.apply(this, args);

            const hadOwnInFullscreen = Object.prototype.hasOwnProperty.call(monitor, 'inFullscreen');
            const prevDesc = hadOwnInFullscreen
                ? Object.getOwnPropertyDescriptor(monitor, 'inFullscreen')
                : null;

            Object.defineProperty(monitor, 'inFullscreen', {
                configurable: true,
                enumerable: true,
                get: () => false,
            });

            try {
                return hook._origUpdateState.apply(this, args);
            } finally {
                if (hadOwnInFullscreen && prevDesc)
                    Object.defineProperty(monitor, 'inFullscreen', prevDesc);
                else
                    delete monitor.inFullscreen;
            }
        };

        tray._updateState = this._wrappedUpdateState;
    }

    _restoreMessageTrayHook() {
        const tray = Main.messageTray;
        if (!this._wrappedUpdateState)
            return;

        if (tray._updateState === this._wrappedUpdateState) {
            if (this._hadOwnUpdateState)
                tray._updateState = this._origUpdateState;
            else
                delete tray._updateState;
        }

        this._origUpdateState = null;
        this._wrappedUpdateState = null;
        this._hadOwnUpdateState = false;
    }

    _installPolicyHooks() {
        const hook = this;
        const targets = [
            {
                proto: MessageTray.NotificationGenericPolicy.prototype,
                evalBypass: () => true,
            },
            {
                proto: MessageTray.NotificationApplicationPolicy.prototype,
                evalBypass: policy => policy._settings.get_boolean(SHOW_BANNERS_KEY),
            },
        ];

        for (const { proto, evalBypass } of targets) {
            const origDesc = Object.getOwnPropertyDescriptor(proto, 'showBanners');
            if (!origDesc || !origDesc.configurable || !origDesc.get)
                continue;

            const origGet = origDesc.get;
            Object.defineProperty(proto, 'showBanners', {
                configurable: true,
                enumerable: origDesc.enumerable,
                get() {
                    if (hook.shouldBypassDndInFullscreen())
                        return evalBypass(this);
                    return origGet.call(this);
                },
            });
            this._policyHooks.push({ proto, origDesc });
        }
    }

    _restorePolicyHooks() {
        for (const { proto, origDesc } of this._policyHooks.splice(0))
            Object.defineProperty(proto, 'showBanners', origDesc);
    }
}
