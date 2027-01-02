import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences, gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { ShortcutRow } from './prefs/shortcutRow.js';
import { createTimerRow } from './prefs/timerGroup.js';
import {
    BANNER_ALIGNMENT_OPTIONS,
    CLICK_BEHAVIOR_OPTIONS,
    HIGHLIGHT_MODE_OPTIONS,
    MODE_INFO,
    PANEL_INDICATOR_OPTIONS,
    getAvailableModes,
    normalizeMode,
} from './shared/constants.js';

const NOTIFICATIONS_SCHEMA = 'org.gnome.desktop.notifications';

function bindComboRow(row, settings, key, options) {
    const model = new Gtk.StringList();
    for (const opt of options)
        model.append(_(opt.title));
    row.model = model;

    let syncing = false;
    const syncFromSettings = () => {
        const current = settings.get_string(key);
        const idx = Math.max(0, options.findIndex(o => o.id === current));
        syncing = true;
        try {
            if (row.selected !== idx)
                row.selected = idx;
            const selectedOpt = options[idx];
            if (selectedOpt?.subtitle)
                row.subtitle = _(selectedOpt.subtitle);
        } finally {
            syncing = false;
        }
    };

    syncFromSettings();

    row.connect('notify::selected', () => {
        if (syncing)
            return;
        const opt = options[row.selected];
        if (!opt)
            return;
        if (opt.subtitle)
            row.subtitle = _(opt.subtitle);
        if (settings.get_string(key) !== opt.id)
            settings.set_string(key, opt.id);
    });

    const sigId = settings.connect(`changed::${key}`, syncFromSettings);
    return () => settings.disconnect(sigId);
}

export default class BetterDndPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        window.set_default_size(680, 620);

        const settings = this.getSettings();
        const notifSettings = new Gio.Settings({ schema_id: NOTIFICATIONS_SCHEMA });
        const cleanups = [];

        const page = new Adw.PreferencesPage({
            title: _('Settings'),
            icon_name: 'preferences-system-notifications-symbolic',
        });

        const modeGroup = new Adw.PreferencesGroup({
            title: _('Notification Mode'),
            description: _('Control notification visibility on the desktop and in fullscreen.'),
        });

        const modeRow = new Adw.ComboRow({
            title: _('Current Mode'),
            subtitle: _('Active notification state synced with the top-right button'),
        });

        let syncingModeRow = false;
        let currentModes = [];
        const rebuildModeRow = () => {
            const alwaysFullscreen = settings.get_boolean('always-show-fullscreen');
            currentModes = getAvailableModes(alwaysFullscreen);
            const model = new Gtk.StringList();
            for (const modeId of currentModes)
                model.append(_(MODE_INFO[modeId].label));

            syncingModeRow = true;
            try {
                modeRow.model = model;
                const active = normalizeMode(settings.get_string('mode'), alwaysFullscreen);
                const idx = Math.max(0, currentModes.indexOf(active));
                modeRow.selected = idx;
                modeRow.subtitle = _(MODE_INFO[currentModes[idx]].description);
            } finally {
                syncingModeRow = false;
            }
        };

        rebuildModeRow();

        modeRow.connect('notify::selected', () => {
            if (syncingModeRow)
                return;
            const modeId = currentModes[modeRow.selected];
            if (!modeId)
                return;
            modeRow.subtitle = _(MODE_INFO[modeId].description);
            if (settings.get_string('mode') !== modeId)
                settings.set_string('mode', modeId);
        });

        const modeSig = settings.connect('changed::mode', rebuildModeRow);
        const alwaysSig = settings.connect('changed::always-show-fullscreen', rebuildModeRow);
        cleanups.push(() => {
            settings.disconnect(modeSig);
            settings.disconnect(alwaysSig);
        });

        const alwaysFullscreenRow = new Adw.SwitchRow({
            title: _('Always Show Notifications in Fullscreen'),
            subtitle: _('Always show banners over fullscreen apps regardless of whether notifications are shown or hidden on the desktop'),
        });
        settings.bind(
            'always-show-fullscreen',
            alwaysFullscreenRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        const clickBehaviorRow = new Adw.ComboRow({
            title: _('Main Button Click Action'),
        });
        cleanups.push(bindComboRow(clickBehaviorRow, settings, 'click-behavior', CLICK_BEHAVIOR_OPTIONS));

        modeGroup.add(modeRow);
        modeGroup.add(alwaysFullscreenRow);
        modeGroup.add(clickBehaviorRow);
        page.add(modeGroup);

        const behaviorGroup = new Adw.PreferencesGroup({
            title: _('Notification Behavior'),
        });

        const { row: timerRow, cleanup: cleanupTimer } = createTimerRow(settings);
        cleanups.push(cleanupTimer);

        const dismissOnHideRow = new Adw.SwitchRow({
            title: _('Dismiss Active Banner When Hiding'),
            subtitle: _('Immediately hide any visible non-critical notification banner when switching to Hide Notifications'),
        });
        settings.bind(
            'dismiss-banner-on-hide',
            dismissOnHideRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        const lockScreenRow = new Adw.SwitchRow({
            title: _('Show Notifications on Lock Screen'),
            subtitle: _('Synced directly with GNOME system notification settings'),
        });
        notifSettings.bind(
            'show-in-lock-screen',
            lockScreenRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        behaviorGroup.add(timerRow);
        behaviorGroup.add(dismissOnHideRow);
        behaviorGroup.add(lockScreenRow);
        page.add(behaviorGroup);

        const advancedGroup = new Adw.PreferencesGroup({
            title: _('Advanced Settings'),
        });

        const shortcutRow = new ShortcutRow(settings, 'toggle-shortcut');
        cleanups.push(() => shortcutRow.cleanup());

        const stylingExpander = new Adw.ExpanderRow({
            title: _('Styling & Appearance'),
            use_markup: false,
            expanded: false,
        });

        const highlightRow = new Adw.ComboRow({
            title: _('Button Highlight Style'),
        });
        cleanups.push(bindComboRow(highlightRow, settings, 'highlight-mode', HIGHLIGHT_MODE_OPTIONS));

        const panelIndicatorRow = new Adw.ComboRow({
            title: _('Top Bar Indicator Icon'),
        });
        cleanups.push(
            bindComboRow(panelIndicatorRow, settings, 'panel-indicator-mode', PANEL_INDICATOR_OPTIONS)
        );

        const alignmentRow = new Adw.ComboRow({
            title: _('Banner Horizontal Position'),
            subtitle: _('Horizontal alignment of popup notification banners'),
        });
        cleanups.push(
            bindComboRow(alignmentRow, settings, 'banner-alignment', BANNER_ALIGNMENT_OPTIONS)
        );

        const keepMenuWithTwoRow = new Adw.SwitchRow({
            title: _('Keep Dropdown Arrow'),
            subtitle: _('Keep the expandable menu arrow on the button when Always Show in Fullscreen is enabled'),
        });
        settings.bind(
            'show-menu-when-two-modes',
            keepMenuWithTwoRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        settings.bind(
            'always-show-fullscreen',
            keepMenuWithTwoRow,
            'sensitive',
            Gio.SettingsBindFlags.GET
        );

        const sysSettingsRow = new Adw.SwitchRow({
            title: _('Show System Notification Settings Link'),
            subtitle: _('Show a shortcut to GNOME Notifications Settings inside the dropdown menu'),
        });
        settings.bind(
            'show-system-settings-action',
            sysSettingsRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );

        stylingExpander.add_row(highlightRow);
        stylingExpander.add_row(panelIndicatorRow);
        stylingExpander.add_row(alignmentRow);
        stylingExpander.add_row(keepMenuWithTwoRow);
        stylingExpander.add_row(sysSettingsRow);

        advancedGroup.add(shortcutRow);
        advancedGroup.add(stylingExpander);
        page.add(advancedGroup);

        window.add(page);

        window.connect('close-request', () => {
            for (const fn of cleanups)
                fn();
            return false;
        });
    }
}
