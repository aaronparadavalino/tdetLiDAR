#pragma once

#include "radar.h"
#include "vl53l0x.h"

/* Call only from the measurement task: sensor and OLED have one owner. */
void radar_control_init(void);
void radar_control_poll(void);
void radar_control_sample(int mm);
