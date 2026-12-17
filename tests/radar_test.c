#include <assert.h>
#include <stdio.h>
#include "radar.h"

int main(void)
{
    radar_t radar;
    radar_init(&radar, 42);
    assert(!radar_config_valid(-90, 95, 0));
    assert(!radar_config_valid(-180, 190, 0));
    assert(!radar_config_valid(90, -90, 0));
    assert(!radar_config_valid(0, 360, -1));
    assert(radar_start(&radar, -90, 90, 75));
    assert(radar.total == 19 && radar_angle(&radar) == -90);
    assert(!radar_start(&radar, 0, 360, 0));
    assert(!radar_begin_capture(&radar, 1));
    assert(radar_begin_capture(&radar, 0));
    int failed[5] = {-1, 8190, 8191, 65535, 500};
    assert(!radar_finish_capture(&radar, failed));
    assert(radar.count == 1 && radar.phase == RADAR_WAITING && radar.distances[0] == -1);
    radar_cancel(&radar);
    assert(radar_start(&radar, -90, 90, 75));
    int samples[5] = {500, 101, 100, -1, 102};
    assert(radar_begin_capture(&radar, 0));
    assert(radar_finish_capture(&radar, samples));
    assert(radar.distances[0] == 101 && radar_angle(&radar) == -80);
    assert(!radar_skip(&radar, 0));
    assert(!radar_begin_capture(&radar, 0));
    for (int i = 1; i < 19; ++i) assert(radar_skip(&radar, i));
    assert(radar.phase == RADAR_COMPLETE && radar_angle(&radar) == 90);
    assert(radar.distances[18] == -1);
    assert(!radar_skip(&radar, 19));
    assert(radar_start(&radar, 0, 360, 0));
    assert(radar.total == 36);
    for (int i = 0; i < 36; ++i) {
        assert(radar_angle(&radar) == i * 10);
        assert(radar_skip(&radar, i));
    }
    assert(radar_angle(&radar) == 350);
    assert(radar_start(&radar, -180, 180, 0));
    assert(radar.total == 36);
    radar_cancel(&radar);
    assert(!radar_begin_capture(&radar, 0));
    assert(radar_start(&radar, 20, 30, 0));
    assert(radar.total == 2);
    radar.automatic = true;
    radar.samples_per_angle = 1;
    int single = 391;
    assert(radar_begin_capture(&radar, 0));
    assert(radar_finish_capture(&radar, &single));
    assert(radar_angle(&radar) == 30 && radar.distances[0] == 391);
    single = -1;
    assert(radar_begin_capture(&radar, 1));
    assert(!radar_finish_capture(&radar, &single));
    assert(radar_angle(&radar) == 20 && radar.distances[1] == -1);
    radar.samples_per_angle = 4;
    int even[] = {101, 201, 100, 500};
    assert(radar_begin_capture(&radar, 0));
    assert(radar_finish_capture(&radar, even));
    assert(radar.distances[0] == 151 && radar_angle(&radar) == 30);
    assert(radar.threshold_mm == 1300);
    radar.samples_per_angle = 1;
    single = 1300;
    assert(radar_begin_capture(&radar, 1));
    assert(radar_finish_capture(&radar, &single) && radar.distances[1] == 1300);
    single = 1301;
    assert(radar_begin_capture(&radar, 0));
    assert(radar_finish_capture(&radar, &single) && radar.distances[0] == -1);
    radar.threshold_mm = 600;
    assert(radar_begin_capture(&radar, 1));
    assert(radar_finish_capture(&radar, &single) && radar.distances[1] == -1);
    puts("radar: range, full circle, median, errors, stale capture and cancellation OK");
    return 0;
}
