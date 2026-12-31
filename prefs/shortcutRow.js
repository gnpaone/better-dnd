import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import { gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export const ShortcutRow = GObject.registerClass(
    class ShortcutRow extends Adw.ActionRow {
        constructor(settings, key) {
            super({
                title: _('Toggle / Cycle Shortcut'),
                subtitle: _('Click to set a global shortcut, or use Backspace to clear'),
                activatable: true,
            });

            this._settings = settings;
            this._key = key;
            this._editor = null;

            this._shortcutLabel = new Gtk.ShortcutLabel({
                disabled_text: _('Disabled'),
                valign: Gtk.Align.CENTER,
            });

            this._clearButton = new Gtk.Button({
                icon_name: 'edit-clear-symbolic',
                valign: Gtk.Align.CENTER,
                tooltip_text: _('Clear shortcut'),
                css_classes: ['flat'],
            });
            this._clearButton.connect('clicked', () => this._saveShortcut(''));

            const box = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 8,
                valign: Gtk.Align.CENTER,
            });
            box.append(this._shortcutLabel);
            box.append(this._clearButton);
            this.add_suffix(box);

            this.connect('activated', () => this._openCaptureDialog());

            this._sigId = this._settings.connect(`changed::${this._key}`, () => this._sync());
            this._sync();
        }

        _sync() {
            const accel = this._settings.get_strv(this._key)[0] || '';
            this._shortcutLabel.accelerator = accel;
            this._clearButton.visible = accel.length > 0;
        }

        _openCaptureDialog() {
            const ctl = new Gtk.EventControllerKey();
            const content = new Adw.StatusPage({
                title: _('Press New Shortcut'),
                description: _('Press a key combination, Backspace to clear, or Escape to cancel.'),
                icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
            });

            this._editor = new Adw.Window({
                modal: true,
                hide_on_close: true,
                transient_for: this.get_root(),
                width_request: 440,
                height_request: 280,
                content,
            });
            this._editor.add_controller(ctl);

            ctl.connect('key-pressed', (_ctl, keyval, keycode, state) => {
                let mask = state & Gtk.accelerator_get_default_mod_mask();
                mask &= ~Gdk.ModifierType.LOCK_MASK;

                if (!mask && keyval === Gdk.KEY_Escape) {
                    this._closeEditor();
                    return Gdk.EVENT_STOP;
                }

                if (!mask && keyval === Gdk.KEY_BackSpace) {
                    this._saveShortcut('');
                    this._closeEditor();
                    return Gdk.EVENT_STOP;
                }

                if (!this._isValidBinding(mask, keycode, keyval) || !this._isValidAccel(mask, keyval))
                    return Gdk.EVENT_STOP;

                const accel = Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask);
                if (accel) {
                    this._saveShortcut(accel);
                    this._closeEditor();
                }
                return Gdk.EVENT_STOP;
            });

            this._editor.present();
        }

        _closeEditor() {
            if (this._editor) {
                this._editor.destroy();
                this._editor = null;
            }
        }

        _saveShortcut(accel) {
            this._settings.set_strv(this._key, accel ? [accel] : []);
        }

        _isValidBinding(mask, keycode, keyval) {
            const forbidden = [
                Gdk.KEY_Home, Gdk.KEY_Left, Gdk.KEY_Up, Gdk.KEY_Right, Gdk.KEY_Down,
                Gdk.KEY_Page_Up, Gdk.KEY_Page_Down, Gdk.KEY_End, Gdk.KEY_Tab,
                Gdk.KEY_KP_Enter, Gdk.KEY_Return, Gdk.KEY_Mode_switch,
            ];
            if (forbidden.includes(keyval))
                return false;
            if (mask === 0)
                return false;
            if (mask === Gdk.ModifierType.SHIFT_MASK && keycode !== 0) {
                const isAscii =
                    (keyval >= Gdk.KEY_a && keyval <= Gdk.KEY_z) ||
                    (keyval >= Gdk.KEY_A && keyval <= Gdk.KEY_Z) ||
                    (keyval >= Gdk.KEY_0 && keyval <= Gdk.KEY_9);
                if (isAscii)
                    return false;
            }
            return true;
        }

        _isValidAccel(mask, keyval) {
            return Gtk.accelerator_valid(keyval, mask) || (keyval === Gdk.KEY_Tab && mask !== 0);
        }

        cleanup() {
            if (this._sigId && this._settings) {
                this._settings.disconnect(this._sigId);
                this._sigId = 0;
            }
            this._closeEditor();
        }
    });
