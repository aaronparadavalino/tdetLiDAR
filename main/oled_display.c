#include "oled_display.h"
#include "proximity.h"

#include <stdio.h>
#include <string.h>
#include <math.h>
#include <stdlib.h>

#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_ssd1306.h"
#include "esp_log.h"
#include "esp_timer.h"

#define OLED_WIDTH 128
#define OLED_HEIGHT 64
#define OLED_I2C_SPEED_HZ 100000
#define OLED_IO_TIMEOUT_MS 250

static const char *TAG = "OLED";
static esp_lcd_panel_io_handle_t panel_io;
static esp_lcd_panel_handle_t panel;
/* SSD1306 page layout: each byte holds eight vertical pixels. */
static uint8_t framebuffer[OLED_WIDTH * OLED_HEIGHT / 8];

/* Five columns per glyph, bit 0 at the top. Digits, then A through Z. */
static const uint8_t font[][5] = {
    {0x3E, 0x51, 0x49, 0x45, 0x3E}, /* 0 */
    {0x00, 0x42, 0x7F, 0x40, 0x00},
    {0x42, 0x61, 0x51, 0x49, 0x46},
    {0x21, 0x41, 0x45, 0x4B, 0x31},
    {0x18, 0x14, 0x12, 0x7F, 0x10},
    {0x27, 0x45, 0x45, 0x45, 0x39},
    {0x3C, 0x4A, 0x49, 0x49, 0x30},
    {0x01, 0x71, 0x09, 0x05, 0x03},
    {0x36, 0x49, 0x49, 0x49, 0x36},
    {0x06, 0x49, 0x49, 0x29, 0x1E},
    {0x7E, 0x11, 0x11, 0x11, 0x7E}, /* A */
    {0x7F, 0x49, 0x49, 0x49, 0x36},
    {0x3E, 0x41, 0x41, 0x41, 0x22},
    {0x7F, 0x41, 0x41, 0x22, 0x1C},
    {0x7F, 0x49, 0x49, 0x49, 0x41},
    {0x7F, 0x09, 0x09, 0x09, 0x01},
    {0x3E, 0x41, 0x49, 0x49, 0x7A},
    {0x7F, 0x08, 0x08, 0x08, 0x7F},
    {0x00, 0x41, 0x7F, 0x41, 0x00},
    {0x20, 0x40, 0x41, 0x3F, 0x01},
    {0x7F, 0x08, 0x14, 0x22, 0x41},
    {0x7F, 0x40, 0x40, 0x40, 0x40},
    {0x7F, 0x02, 0x0C, 0x02, 0x7F},
    {0x7F, 0x04, 0x08, 0x10, 0x7F},
    {0x3E, 0x41, 0x41, 0x41, 0x3E},
    {0x7F, 0x09, 0x09, 0x09, 0x06},
    {0x3E, 0x41, 0x51, 0x21, 0x5E},
    {0x7F, 0x09, 0x19, 0x29, 0x46},
    {0x46, 0x49, 0x49, 0x49, 0x31},
    {0x01, 0x01, 0x7F, 0x01, 0x01},
    {0x3F, 0x40, 0x40, 0x40, 0x3F},
    {0x1F, 0x20, 0x40, 0x20, 0x1F},
    {0x3F, 0x40, 0x38, 0x40, 0x3F},
    {0x63, 0x14, 0x08, 0x14, 0x63},
    {0x07, 0x08, 0x70, 0x08, 0x07},
    {0x61, 0x51, 0x49, 0x45, 0x43}, /* Z */
};

static void draw_pixel(int x, int y)
{
    if (x >= 0 && x < OLED_WIDTH && y >= 0 && y < OLED_HEIGHT)
    {
        framebuffer[(y / 8) * OLED_WIDTH + x] |= (uint8_t)(1U << (y % 8));
    }
}

static void draw_text(int x, int y, const char *text, int scale)
{
    for (; *text != '\0' && x < OLED_WIDTH; ++text, x += 6 * scale)
    {
        int index;
        if (*text >= '0' && *text <= '9')
        {
            index = *text - '0';
        }
        else if (*text >= 'A' && *text <= 'Z')
        {
            index = 10 + *text - 'A';
        }
        else
        {
            if (*text == '-' || *text == '+') {
                for (int col = 0; col < 5 * scale; ++col)
                    for (int dy = 0; dy < scale; ++dy) draw_pixel(x + col, y + 3 * scale + dy);
                if (*text == '+')
                    for (int row = 0; row < 7 * scale; ++row)
                        for (int dx = 0; dx < scale; ++dx) draw_pixel(x + 2 * scale + dx, y + row);
            } else if (*text == '/') {
                for (int row = 0; row < 7 * scale; ++row) draw_pixel(x + 4 * scale - row * 4 / 7, y + row);
            }
            continue; /* Spaces and unsupported characters are blank. */
        }

        for (int col = 0; col < 5; ++col)
        {
            for (int row = 0; row < 7; ++row)
            {
                if ((font[index][col] & (1U << row)) == 0)
                {
                    continue;
                }
                for (int dx = 0; dx < scale; ++dx)
                {
                    for (int dy = 0; dy < scale; ++dy)
                    {
                        draw_pixel(x + col * scale + dx, y + row * scale + dy);
                    }
                }
            }
        }
    }
}

static void draw_centered(int y, const char *text, int scale)
{
    int width = ((int)strlen(text) * 6 - 1) * scale;
    draw_text((OLED_WIDTH - width) / 2, y, text, scale);
}

static void draw_frame(const char *title)
{
    memset(framebuffer, 0, sizeof(framebuffer));
    draw_centered(2, title, 1);
    for (int x = 0; x < OLED_WIDTH; ++x)
    {
        draw_pixel(x, 12);
    }
}

static void draw_proximity_bar(uint16_t distance_mm, bool fill_visible)
{
    const int top = 55;
    const int bottom = OLED_HEIGHT - 1;
    const int inner_width = OLED_WIDTH - 2;

    for (int x = 0; x < OLED_WIDTH; ++x)
    {
        draw_pixel(x, top);
        draw_pixel(x, bottom);
    }
    for (int y = top; y <= bottom; ++y)
    {
        draw_pixel(0, y);
        draw_pixel(OLED_WIDTH - 1, y);
    }

    if (!fill_visible)
    {
        return;
    }

    int filled_columns = 0;
    if (distance_mm <= PROXIMITY_NEAR_MM)
    {
        filled_columns = inner_width;
    }
    else if (distance_mm < PROXIMITY_FAR_MM)
    {
        filled_columns = (uint32_t)(PROXIMITY_FAR_MM - distance_mm) * inner_width
                         / (PROXIMITY_FAR_MM - PROXIMITY_NEAR_MM);
    }

    for (int x = 1; x <= filled_columns; ++x)
    {
        for (int y = top + 1; y < bottom; ++y)
        {
            draw_pixel(x, y);
        }
    }
}

static esp_err_t flush_frame(void)
{
    return esp_lcd_panel_draw_bitmap(panel, 0, 0, OLED_WIDTH, OLED_HEIGHT, framebuffer);
}

static void update_display(void)
{
    esp_err_t ret = flush_frame();
    if (ret != ESP_OK)
    {
        ESP_LOGW(TAG, "Error actualizando OLED: %s; continuando por consola",
                 esp_err_to_name(ret));
        oled_display_deinit();
    }
}

esp_err_t oled_display_init(i2c_master_bus_handle_t bus)
{
    if (bus == NULL)
    {
        return ESP_ERR_INVALID_ARG;
    }
    if (panel_io != NULL)
    {
        return ESP_ERR_INVALID_STATE;
    }

    const uint8_t addresses[] = {0x3C, 0x3D};
    uint8_t address = 0;
    for (size_t i = 0; i < sizeof(addresses) / sizeof(addresses[0]); ++i)
    {
        esp_err_t ret = i2c_master_probe(bus, addresses[i], 100);
        if (ret == ESP_OK)
        {
            address = addresses[i];
            break;
        }
        if (ret != ESP_ERR_NOT_FOUND)
        {
            return ret;
        }
    }
    if (address == 0)
    {
        return ESP_ERR_NOT_FOUND;
    }

    esp_lcd_panel_io_i2c_config_t io_config = {
        .dev_addr = address,
        .scl_speed_hz = OLED_I2C_SPEED_HZ,
        .control_phase_bytes = 1,
        .dc_bit_offset = 6,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
        .transaction_timeout_ms = OLED_IO_TIMEOUT_MS,
    };
    esp_err_t ret = esp_lcd_new_panel_io_i2c(bus, &io_config, &panel_io);
    if (ret != ESP_OK)
    {
        return ret;
    }

    esp_lcd_panel_ssd1306_config_t ssd1306_config = {
        .height = OLED_HEIGHT,
    };
    esp_lcd_panel_dev_config_t panel_config = {
        .bits_per_pixel = 1,
        .reset_gpio_num = -1,
        .vendor_config = &ssd1306_config,
    };
    ret = esp_lcd_new_panel_ssd1306(panel_io, &panel_config, &panel);
    if (ret != ESP_OK) goto fail;
    ret = esp_lcd_panel_reset(panel);
    if (ret != ESP_OK) goto fail;
    ret = esp_lcd_panel_init(panel);
    if (ret != ESP_OK) goto fail;
    ret = esp_lcd_panel_mirror(panel, true, true);
    if (ret != ESP_OK) goto fail;
    ret = esp_lcd_panel_invert_color(panel, false);
    if (ret != ESP_OK) goto fail;

    memset(framebuffer, 0, sizeof(framebuffer));
    ret = flush_frame();
    if (ret != ESP_OK) goto fail;
    ret = esp_lcd_panel_disp_on_off(panel, true);
    if (ret != ESP_OK) goto fail;

    ESP_LOGI(TAG, "OLED SSD1306 128x64 lista en 0x%02X", address);
    return ESP_OK;

fail:
    oled_display_deinit();
    return ret;
}

void oled_display_deinit(void)
{
    if (panel != NULL)
    {
        esp_lcd_panel_del(panel);
        panel = NULL;
    }
    if (panel_io != NULL)
    {
        esp_lcd_panel_io_del(panel_io);
        panel_io = NULL;
    }
}

void oled_display_show_status(const char *message)
{
    if (panel == NULL || message == NULL)
    {
        return;
    }
    draw_frame("DISTANCIA");
    draw_centered(27, message, 1);
    update_display();
}

void oled_display_show_distance(uint16_t distance_mm)
{
    if (panel == NULL)
    {
        return;
    }
    if (distance_mm >= SENSOR_INVALID_READING_MM)
    {
        oled_display_show_status("FUERA DE RANGO");
        return;
    }

    bool very_close = distance_mm < PROXIMITY_ALERT_MM;
    int64_t now_ms = esp_timer_get_time() / 1000;
    bool flash_on = (now_ms / PROXIMITY_BLINK_HALF_PERIOD_MS) % 2 == 0;
    char value[6];
    snprintf(value, sizeof(value), "%u", (unsigned)distance_mm);
    draw_frame(very_close && flash_on ? "MUY CERCA" : "DISTANCIA");
    draw_centered(21, value, 3);
    draw_centered(45, "MM", 1);
    draw_proximity_bar(distance_mm, !very_close || flash_on);
    update_display();
}

static void draw_line(int x0, int y0, int x1, int y1)
{
    int dx = abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    int dy = -abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    int error = dx + dy;
    while (true) {
        draw_pixel(x0, y0);
        if (x0 == x1 && y0 == y1) break;
        int twice = 2 * error;
        if (twice >= dy) { error += dy; x0 += sx; }
        if (twice <= dx) { error += dx; y0 += sy; }
    }
}

static void draw_circle(int center_x, int center_y, int radius)
{
    int x = radius;
    int y = 0;
    int error = 0;
    while (x >= y) {
        draw_pixel(center_x + x, center_y + y);
        draw_pixel(center_x + y, center_y + x);
        draw_pixel(center_x - y, center_y + x);
        draw_pixel(center_x - x, center_y + y);
        draw_pixel(center_x - x, center_y - y);
        draw_pixel(center_x - y, center_y - x);
        draw_pixel(center_x + y, center_y - x);
        draw_pixel(center_x + x, center_y - y);
        ++y;
        if (error <= 0) error += 2 * y + 1;
        if (error > 0) { --x; error -= 2 * x + 1; }
    }
}

void oled_display_show_radar(const radar_t *radar)
{
    if (!panel || !radar) return;
    memset(framebuffer, 0, sizeof(framebuffer));
    char text[24];
    const int center_x = 25;
    const int center_y = 42;
    const int radar_radius = 20;
    const int maximum = radar->threshold_mm + radar->radius_mm;
    const float radians = 0.01745329252f;

    draw_text(0, 0, "LIDAR 2D", 1);
    draw_line(52, 0, 52, OLED_HEIGHT - 1);
    draw_text(56, 10, "UM", 1);
    snprintf(text, sizeof(text), "%d", radar->threshold_mm);
    draw_text(74, 10, text, 1);
    draw_text(56, 22, "ANG", 1);
    snprintf(text, sizeof(text), "%+d", radar_angle(radar));
    draw_text(74, 22, text, 1);

    int measure = -1;
    if (radar->last_index >= 0 && radar->last_index < radar->total) {
        int candidate = radar->distances[radar->last_index];
        if (candidate >= 0 && candidate <= radar->threshold_mm) measure = candidate;
    }
    draw_text(56, 34, "MED", 1);
    if (measure >= 0) {
        snprintf(text, sizeof(text), "%d", measure);
        draw_text(74, 34, text, 1);
    }
    draw_text(56, 48, "P", 1);
    snprintf(text, sizeof(text), "%d/%d", radar->count, radar->total);
    draw_text(68, 48, text, 1);

    draw_circle(center_x, center_y, radar_radius);
    for (int angle = 0; angle < 360; angle += 10) {
        draw_pixel(center_x + (int)lroundf(radar_radius * sinf(angle * radians)),
                   center_y - (int)lroundf(radar_radius * cosf(angle * radians)));
    }
    if (radar->phase == RADAR_WAITING || radar->phase == RADAR_MEASURING) {
        float angle = radar_angle(radar) * radians;
        draw_line(center_x, center_y,
                  center_x + (int)lroundf(radar_radius * sinf(angle)),
                  center_y - (int)lroundf(radar_radius * cosf(angle)));
    }
    for (int i = 0; i < radar->count; ++i) {
        if (radar->distances[i] < 0 || radar->distances[i] > radar->threshold_mm) continue;
        float angle = (radar->start_deg + i * RADAR_STEP_DEG) * radians;
        float point_radius = radar_radius * (radar->distances[i] + radar->radius_mm) / maximum;
        int x = center_x + (int)lroundf(point_radius * sinf(angle));
        int y = center_y - (int)lroundf(point_radius * cosf(angle));
        draw_pixel(x, y); draw_pixel(x - 1, y); draw_pixel(x + 1, y);
        draw_pixel(x, y - 1); draw_pixel(x, y + 1);
    }
    draw_pixel(center_x, center_y);
    update_display();
}
