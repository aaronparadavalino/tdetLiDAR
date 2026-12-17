#pragma once

#include <stdbool.h>
#include <stdint.h>

#define RADAR_STEP_DEG 10
#define RADAR_MAX_POINTS 36
#define RADAR_SAMPLES 5
#define RADAR_MAX_SAMPLES 31

typedef enum {
    RADAR_IDLE, RADAR_WAITING, RADAR_MEASURING, RADAR_COMPLETE, RADAR_CANCELLED
} radar_phase_t;

typedef struct {
    uint32_t boot;
    uint32_t scan;
    uint32_t revision;
    radar_phase_t phase;
    int start_deg;
    int end_deg;
    int radius_mm;
    int threshold_mm;
    int total;
    int cursor, direction, samples_per_angle, last_index;
    bool automatic;
    int count;
    /* -1 means explicitly skipped, never an obstacle at zero distance. */
    int distances[RADAR_MAX_POINTS];
    const char *message;
} radar_t;

bool radar_config_valid(int start, int end, int radius);
void radar_init(radar_t *radar, uint32_t boot);
bool radar_start(radar_t *radar, int start, int end, int radius);
int radar_angle(const radar_t *radar);
bool radar_begin_capture(radar_t *radar, int index);
bool radar_finish_capture(radar_t *radar, const int *samples);
bool radar_skip(radar_t *radar, int index);
void radar_cancel(radar_t *radar);
const char *radar_phase_name(radar_phase_t phase);
