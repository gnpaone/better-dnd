import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import { gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {
    ALL_MODES,
    MAX_TIMER_MINUTES,
    MODE_INFO,
    TIMER_BEHAVIOR_OPTIONS,
    TimerBehavior,
    getAvailableModes,
    normalizeTimerModes,
} from '../shared/constants.js';

function createModeButton(modeId) {
    const info = MODE_INFO[modeId];
    const icon = new Gtk.Image({ icon_name: info.iconName });
    const label = new Gtk.Label({ label: _(info.subtitle) });
    const content = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
    });
    content.append(icon);
    content.append(label);

    return new Gtk.ToggleButton({
        child: content,
        tooltip_text: _(info.label),
    });
}

function createMinuteEntry(onCommit) {
    const entry = new Gtk.Entry({
        input_purpose: Gtk.InputPurpose.DIGITS,
        max_length: 4,
        max_width_chars: 4,
        width_chars: 4,
        xalign: 0.5,
        valign: Gtk.Align.CENTER,
        tooltip_text: _('Minutes (1–6000)'),
    });

    let updatingText = false;
    let lastValidMinutes = 15;

    const setMinutes = minutes => {
        lastValidMinutes = Math.min(MAX_TIMER_MINUTES, Math.max(1, Math.round(minutes)));
        const text = String(lastValidMinutes);
        if (entry.text !== text) {
            updatingText = true;
            entry.text = text;
            updatingText = false;
        }
    };

    entry.connect('changed', () => {
        if (updatingText)
            return;

        const digits = entry.text.replace(/[^0-9]/g, '').replace(/^0+/, '');
        if (digits === '') {
            if (entry.text !== '') {
                updatingText = true;
                entry.text = '';
                updatingText = false;
            }
            return;
        }

        let num = parseInt(digits, 10);
        if (num > MAX_TIMER_MINUTES)
            num = MAX_TIMER_MINUTES;

        const normalized = String(num);
        if (entry.text !== normalized) {
            updatingText = true;
            entry.text = normalized;
            entry.set_position(-1);
            updatingText = false;
        }

        lastValidMinutes = num;
        onCommit(num);
    });

    const restoreIfEmpty = () => {
        if (entry.text === '')
            setMinutes(lastValidMinutes);
    };

    const focusController = new Gtk.EventControllerFocus();
    focusController.connect('leave', restoreIfEmpty);
    entry.add_controller(focusController);
    entry.connect('activate', restoreIfEmpty);

    return { entry, setMinutes };
}

export function createTimerRow(settings) {
    const expander = new Adw.ExpanderRow({
        title: _('Use Timer'),
        subtitle: _('Temporarily switch notification mode for a set duration'),
        show_enable_switch: true,
    });
    settings.bind(
        'timer-enabled',
        expander,
        'enable-expansion',
        Gio.SettingsBindFlags.DEFAULT
    );

    const transitionRow = new Adw.PreferencesRow({ activatable: false });
    const transitionBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        margin_top: 10,
        margin_bottom: 10,
        margin_start: 12,
        margin_end: 12,
    });

    const headerLine = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12,
        valign: Gtk.Align.CENTER,
    });

    const titleBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 2,
        hexpand: true,
        valign: Gtk.Align.CENTER,
    });
    const transitionTitle = new Gtk.Label({
        label: _('Timer Mode'),
        xalign: 0,
        css_classes: ['title'],
    });
    const transitionSubtitle = new Gtk.Label({
        xalign: 0,
        wrap: true,
        css_classes: ['subtitle', 'dim-label'],
    });
    titleBox.append(transitionTitle);
    titleBox.append(transitionSubtitle);

    const behaviorModel = new Gtk.StringList();
    for (const opt of TIMER_BEHAVIOR_OPTIONS)
        behaviorModel.append(_(opt.title));
    const behaviorDropDown = new Gtk.DropDown({
        model: behaviorModel,
        valign: Gtk.Align.CENTER,
    });

    headerLine.append(titleBox);
    headerLine.append(behaviorDropDown);

    const selectorsLine = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 10,
        valign: Gtk.Align.CENTER,
        margin_top: 2,
    });

    const targetGroup = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        css_classes: ['linked'],
    });
    const arrowIcon = new Gtk.Image({
        icon_name: 'go-next-symbolic',
        valign: Gtk.Align.CENTER,
        css_classes: ['dim-label'],
    });
    const afterGroup = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        css_classes: ['linked'],
    });

    const targetButtons = new Map();
    const afterButtons = new Map();
    let syncingButtons = false;

    for (const modeId of ALL_MODES) {
        targetButtons.set(modeId, createModeButton(modeId));
        afterButtons.set(modeId, createModeButton(modeId));
    }

    selectorsLine.append(targetGroup);
    selectorsLine.append(arrowIcon);
    selectorsLine.append(afterGroup);

    transitionBox.append(headerLine);
    transitionBox.append(selectorsLine);
    transitionRow.child = transitionBox;

    let syncingBehavior = false;
    const syncBehavior = () => {
        const current = settings.get_string('timer-behavior');
        const idx = Math.max(0, TIMER_BEHAVIOR_OPTIONS.findIndex(o => o.id === current));
        const opt = TIMER_BEHAVIOR_OPTIONS[idx];

        syncingBehavior = true;
        try {
            if (behaviorDropDown.selected !== idx)
                behaviorDropDown.selected = idx;
            transitionSubtitle.label = _(opt.subtitle);
            selectorsLine.visible = opt.id === TimerBehavior.MANUAL;
        } finally {
            syncingBehavior = false;
        }
    };

    syncBehavior();

    behaviorDropDown.connect('notify::selected', () => {
        if (syncingBehavior)
            return;
        const opt = TIMER_BEHAVIOR_OPTIONS[behaviorDropDown.selected];
        if (!opt)
            return;
        if (settings.get_string('timer-behavior') !== opt.id)
            settings.set_string('timer-behavior', opt.id);
        syncBehavior();
    });

    const rebuildGroupChildren = (group, buttonsMap, visibleModes, activeMode) => {
        while (group.get_first_child())
            group.remove(group.get_first_child());
        for (const modeId of visibleModes) {
            const btn = buttonsMap.get(modeId);
            btn.active = modeId === activeMode;
            group.append(btn);
        }
    };

    const syncTransitionButtons = () => {
        const alwaysFullscreen = settings.get_boolean('always-show-fullscreen');
        const available = getAvailableModes(alwaysFullscreen);
        const { targetMode, afterMode } = normalizeTimerModes(
            settings.get_string('timer-target-mode'),
            settings.get_string('timer-after-mode'),
            alwaysFullscreen
        );
        const afterVisible = available.filter(modeId => modeId !== targetMode);

        syncingButtons = true;
        try {
            rebuildGroupChildren(targetGroup, targetButtons, available, targetMode);
            rebuildGroupChildren(afterGroup, afterButtons, afterVisible, afterMode);
        } finally {
            syncingButtons = false;
        }
    };

    syncTransitionButtons();

    for (const [modeId, tBtn] of targetButtons) {
        tBtn.connect('toggled', () => {
            if (syncingButtons)
                return;
            if (!tBtn.active) {
                if (settings.get_string('timer-target-mode') === modeId) {
                    syncingButtons = true;
                    tBtn.active = true;
                    syncingButtons = false;
                }
                return;
            }

            const alwaysFullscreen = settings.get_boolean('always-show-fullscreen');
            const { targetMode, afterMode } = normalizeTimerModes(
                modeId,
                settings.get_string('timer-after-mode'),
                alwaysFullscreen
            );
            if (settings.get_string('timer-target-mode') !== targetMode)
                settings.set_string('timer-target-mode', targetMode);
            if (settings.get_string('timer-after-mode') !== afterMode)
                settings.set_string('timer-after-mode', afterMode);

            syncTransitionButtons();
        });
    }

    for (const [modeId, aBtn] of afterButtons) {
        aBtn.connect('toggled', () => {
            if (syncingButtons)
                return;
            if (!aBtn.active) {
                if (settings.get_string('timer-after-mode') === modeId) {
                    syncingButtons = true;
                    aBtn.active = true;
                    syncingButtons = false;
                }
                return;
            }

            if (settings.get_string('timer-after-mode') !== modeId)
                settings.set_string('timer-after-mode', modeId);

            syncTransitionButtons();
        });
    }

    const durationsRow = new Adw.ActionRow({
        title: _('Timer Durations (minutes)'),
        subtitle: _('Three quick durations up to 6000 min (100 hours)'),
    });

    const entriesBox = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        valign: Gtk.Align.CENTER,
    });

    let syncingDurations = false;
    const minuteEntries = [0, 1, 2].map(index => {
        const handle = createMinuteEntry(minutes => {
            if (syncingDurations)
                return;
            const current = settings.get_value('timer-duration-list').deepUnpack().slice(0, 3);
            while (current.length < 3)
                current.push(900);
            current[index] = minutes * 60;
            settings.set_value('timer-duration-list', new GLib.Variant('ai', current));
        });
        entriesBox.append(handle.entry);
        return handle;
    });
    durationsRow.add_suffix(entriesBox);

    const syncDurationsFromSettings = () => {
        const current = settings.get_value('timer-duration-list').deepUnpack().slice(0, 3);
        syncingDurations = true;
        try {
            minuteEntries.forEach((handle, i) => {
                const mins = Math.round((current[i] ?? 900) / 60);
                handle.setMinutes(mins);
            });
        } finally {
            syncingDurations = false;
        }
    };

    syncDurationsFromSettings();

    expander.add_row(transitionRow);
    expander.add_row(durationsRow);

    const signalIds = [
        settings.connect('changed::always-show-fullscreen', syncTransitionButtons),
        settings.connect('changed::timer-behavior', syncBehavior),
        settings.connect('changed::timer-target-mode', syncTransitionButtons),
        settings.connect('changed::timer-after-mode', syncTransitionButtons),
        settings.connect('changed::timer-duration-list', syncDurationsFromSettings),
    ];

    const cleanup = () => {
        for (const id of signalIds)
            settings.disconnect(id);
    };

    return { row: expander, cleanup };
}
