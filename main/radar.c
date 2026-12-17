#include "radar.h"
#include "proximity.h"

#include <string.h>

bool radar_config_valid(int start, int end, int radius)
{
    return start >= -180 && start <= 350 && end >= -170 && end <= 360
        && end > start && end - start <= 360
        && start % RADAR_STEP_DEG == 0 && end % RADAR_STEP_DEG == 0
        && radius >= 0 && radius <= 5000;
}

void radar_init(radar_t *radar, uint32_t boot)
{
    memset(radar, 0, sizeof(*radar));
    radar->boot = boot;
    radar->start_deg = -90;
    radar->end_deg = 90;
    radar->radius_mm = 127;
    radar->threshold_mm = 1300;
    radar->total = 19;
    radar->samples_per_angle = RADAR_SAMPLES;
    radar->last_index = -1;
    radar->message = "ready";
}

bool radar_start(radar_t *radar, int start, int end, int radius)
{
    if (!radar_config_valid(start, end, radius)
        || radar->phase == RADAR_WAITING || radar->phase == RADAR_MEASURING) return false;
    radar->scan++;
    radar->revision++;
    radar->start_deg = start;
    radar->end_deg = end;
    radar->radius_mm = radius;
    radar->total = (end - start) / RADAR_STEP_DEG + (end - start == 360 ? 0 : 1);
    radar->count = 0;
    radar->cursor = 0;
    radar->last_index = -1;
    radar->direction = 1;
    for (int i = 0; i < RADAR_MAX_POINTS; ++i) radar->distances[i] = -1;
    radar->phase = RADAR_WAITING;
    radar->message = "position";
    return true;
}

int radar_angle(const radar_t *radar)
{
    int index = radar->cursor;
    return radar->start_deg + index * RADAR_STEP_DEG;
}

bool radar_begin_capture(radar_t *radar, int index)
{
    if (radar->phase != RADAR_WAITING || index != radar->cursor) return false;
    radar->phase = RADAR_MEASURING;
    radar->message = "hold";
    radar->revision++;
    return true;
}

static void advance(radar_t *radar, int mm)
{
    radar->last_index = radar->cursor;
    radar->distances[radar->cursor] = mm;
    if (radar->cursor >= radar->count) radar->count = radar->cursor + 1;
    radar->phase = RADAR_WAITING;
    if (radar->automatic) {
        if (radar->cursor == radar->total - 1) radar->direction = -1;
        if (radar->cursor == 0) radar->direction = 1;
        radar->cursor += radar->direction;
    } else if (radar->count == radar->total) {
        radar->phase = RADAR_COMPLETE;
    } else {
        radar->cursor++;
    }
    radar->message = radar->phase == RADAR_COMPLETE ? "complete" : "position";
    radar->revision++;
}

bool radar_finish_capture(radar_t *radar, const int *samples)
{
    if (radar->phase != RADAR_MEASURING) return false;
    int sorted[RADAR_MAX_SAMPLES];
    int count = 0;
    for (int i = 0; i < radar->samples_per_angle; ++i) {
        if (samples[i] < 0 || samples[i] > SENSOR_MAX_RANGE_MM) continue;
        int j = count;
        while (j > 0 && sorted[j - 1] > samples[i]) {
            sorted[j] = sorted[j - 1];
            --j;
        }
        sorted[j] = samples[i];
        ++count;
    }
    if (count <= radar->samples_per_angle / 2) {
        advance(radar, -1);
        return false;
    }
    int median = count % 2 ? sorted[count / 2]
        : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
    advance(radar, median <= radar->threshold_mm ? median : -1);
    return true;
}

bool radar_skip(radar_t *radar, int index)
{
    if (radar->phase != RADAR_WAITING || index != radar->cursor) return false;
    advance(radar, -1);
    return true;
}

void radar_cancel(radar_t *radar)
{
    if (radar->phase != RADAR_WAITING && radar->phase != RADAR_MEASURING) return;
    radar->phase = RADAR_CANCELLED;
    radar->message = "cancelled";
    radar->revision++;
}

const char *radar_phase_name(radar_phase_t phase)
{
    switch (phase) {
        case RADAR_WAITING: return "waiting";
        case RADAR_MEASURING: return "measuring";
        case RADAR_COMPLETE: return "complete";
        case RADAR_CANCELLED: return "cancelled";
        default: return "idle";
    }
}
