import GLib from 'gi://GLib';

export class TimerManager {
    constructor() {
        this._tickId = 0;
        this._activeDuration = 0;
        this._endTimeUs = 0;
        this._remainingSeconds = 0;
    }

    get isRunning() {
        return this._tickId !== 0;
    }

    get activeDuration() {
        return this._activeDuration;
    }

    get remainingSeconds() {
        return this._remainingSeconds;
    }

    start(durationSeconds, onTick, onExpire) {
        this.stop();

        if (!durationSeconds || durationSeconds <= 0)
            return;

        this._activeDuration = durationSeconds;
        this._remainingSeconds = durationSeconds;
        this._endTimeUs = GLib.get_monotonic_time() + durationSeconds * 1_000_000;

        if (this._tickId) {
            GLib.Source.remove(this._tickId);
            this._tickId = 0;
        }
        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            const remaining = Math.ceil((this._endTimeUs - GLib.get_monotonic_time()) / 1_000_000);
            if (remaining <= 0) {
                this._tickId = 0;
                this._activeDuration = 0;
                this._endTimeUs = 0;
                this._remainingSeconds = 0;
                onExpire();
                return GLib.SOURCE_REMOVE;
            }

            this._remainingSeconds = remaining;
            onTick(remaining);
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._tickId) {
            GLib.Source.remove(this._tickId);
            this._tickId = 0;
        }
        this._activeDuration = 0;
        this._endTimeUs = 0;
        this._remainingSeconds = 0;
    }

    destroy() {
        this.stop();
    }
}
