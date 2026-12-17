#pragma once

#include <stdint.h>

#include "driver/i2c_master.h"
#include "esp_err.h"
#include "radar.h"

/* One SSD1306 128x64 display, updated from the measurement task. */
esp_err_t oled_display_init(i2c_master_bus_handle_t bus);
void oled_display_deinit(void);

/* These are no-ops when the optional display is unavailable. */
void oled_display_show_status(const char *message);
void oled_display_show_distance(uint16_t distance_mm);
void oled_display_show_radar(const radar_t *radar);
