<p align="center">
  <img src="assets/better-dnd.png" width="96" height="96" alt="Better DND icon">
</p>

# Better DND

Replaces GNOME's Quick Settings **Do Not Disturb** button with a multi-mode notification selector, giving you control over desktop and fullscreen notifications.

## Features

- Switch between hiding notifications, showing them on the desktop, or allowing them over fullscreen apps right from Quick Settings
- Optionally always allow notifications in fullscreen even while desktop notifications are muted, simplifying the menu down to two modes
- Set a quick timer to switch modes temporarily and automatically revert when time runs out
- Manage GNOME Shell's not-so-obvious notification settings

## Installation

### From Source

```bash
make install
```

Log out and back in (on Wayland), then enable:

```bash
gnome-extensions enable better-dnd@gnpaone.github.io
gnome-extensions prefs better-dnd@gnpaone.github.io
```

### From GNOME Extensions

[![Get it on GNOME Extensions](https://img.shields.io/badge/Get%20it%20on-GNOME%20Extensions-4A86CF?logo=gnome&logoColor=white)](https://extensions.gnome.org/extension/12569/better-dnd) [![Gnome Extensions Version](https://img.shields.io/gnome-extensions/v/better-dnd%40gnpaone.github.io)](https://extensions.gnome.org/extension/12569/better-dnd) [![Gnome Extensions Downloads](https://img.shields.io/gnome-extensions/dt/better-dnd%40gnpaone.github.io)](https://extensions.gnome.org/extension/12569/better-dnd)


## Translations

Translatable strings are tracked in [`po/messages.pot`](po/messages.pot). To add a translation (for example, French `fr`):

```bash
msginit -i po/messages.pot -l fr -o po/fr.po
```

To refresh `po/messages.pot` and merge existing `.po` files after code changes:

```bash
make pot
```

## License

GNU General Public License v3.0 or later — see [LICENSE](LICENSE).
