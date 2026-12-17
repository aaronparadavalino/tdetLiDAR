#include "radar_control.h"
#include "oled_display.h"
#include "proximity.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <inttypes.h>
#include <errno.h>
#include <limits.h>

#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define RADAR_BUTTON GPIO_NUM_27
#define BUTTON_DEBOUNCE_MS 60
#define BUTTON_CANCEL_MS 1500

static radar_t radar;
static bool serial_ready;
static bool button_ready;
static char command[128];
static size_t command_length;
static bool dropping;
static int raw_button = 1;
static int stable_button = 1;
static bool button_armed;
static bool long_press;
static int64_t button_changed_at;
static int64_t pressed_at;
static int64_t published_at;

static void publish(void)
{
    printf("RADAR {\"v\":2,\"boot\":%" PRIu32 ",\"scan\":%" PRIu32
           ",\"revision\":%" PRIu32 ",\"phase\":\"%s\",\"start\":%d,\"end\":%d,"
           "\"step\":10,\"maxRange\":%d,\"threshold\":%d,\"samples\":%d,\"auto\":%d,\"radius\":%d,\"total\":%d,\"count\":%d,\"angle\":%d,"
           "\"message\":\"%s\",\"points\":[",
           radar.boot, radar.scan, radar.revision, radar_phase_name(radar.phase),
           radar.start_deg, radar.end_deg, SENSOR_MAX_RANGE_MM, radar.threshold_mm, radar.samples_per_angle, radar.automatic, radar.radius_mm, radar.total,
           radar.count, radar_angle(&radar), radar.message);
    for (int i = 0; i < radar.count; ++i) {
        if (i) printf(",");
        if (radar.distances[i] < 0) printf("null");
        else printf("%d", radar.distances[i]);
    }
    printf("]}\n");
    fflush(stdout);
    published_at = esp_timer_get_time() / 1000;
}

static void show(void)
{
    oled_display_show_radar(&radar);
    publish();
}

static int group[RADAR_MAX_SAMPLES];
static int collected;

static void begin_group(void)
{
    if (!radar_begin_capture(&radar, radar.cursor)) return;
    collected = 0;
    show();
}

void radar_control_sample(int mm)
{
    if (radar.automatic && radar.phase == RADAR_WAITING) begin_group();
    if (radar.phase != RADAR_MEASURING) return;
    group[collected++] = mm;
    if (collected == radar.samples_per_angle) {
        radar_finish_capture(&radar, group);
        show();
    }
}

/* Strict bounded integers: reject overflow, trailing text and extra arguments. */
static bool parse_integer(const char *text, int64_t *value)
{
    if (!text || !*text) return false;
    char *end;
    errno = 0;
    long long number = strtoll(text, &end, 10);
    if (errno || *end) return false;
    *value = number;
    return true;
}

static void handle_command(void)
{
    char *tokens[10];
    int count = 0;
    char *save;
    for (char *token = strtok_r(command, " ", &save); token;
         token = strtok_r(NULL, " ", &save)) {
        if (count == 10) return;
        tokens[count++] = token;
    }
    if (count < 2 || strcmp(tokens[0], "RADAR")) return;
    if (count == 2 && !strcmp(tokens[1], "STATUS")) { publish(); return; }
    if (count < 4) return;
    int64_t v[8];
    for (int i = 2; i < count; ++i)
        if (!parse_integer(tokens[i], &v[i - 2])) return;
    if (v[0] != radar.boot || v[1] != radar.scan) { publish(); return; }
    if (count == 4 && !strcmp(tokens[1], "STOP")) {
        radar_cancel(&radar);
        show();
    } else if ((count == 9 || count == 10) && !strcmp(tokens[1], "CONFIG")) {
        if (count == 10 && (v[7] < 1 || v[7] > SENSOR_MAX_RANGE_MM)) return;
        for (int i = 2; i < 7; ++i) if (v[i] < INT_MIN || v[i] > INT_MAX) return;
        if (!radar_config_valid(v[2], v[3], v[4]) || v[5] < 1 ||
            v[5] > RADAR_MAX_SAMPLES || (v[6] != 0 && v[6] != 1)) return;
        radar_cancel(&radar);
        if (count == 10) radar.threshold_mm = (int)v[7];
        radar.samples_per_angle = v[5];
        radar.automatic = v[6];
        radar_start(&radar, v[2], v[3], v[4]);
        button_armed = false;
        show();
    } else if (count == 5 && !strcmp(tokens[1], "ACCEPT") &&
               !radar.automatic && v[2] == radar.revision) {
        button_armed = false;
        if (radar.phase == RADAR_WAITING) begin_group();
        else if (radar.phase == RADAR_COMPLETE || radar.phase == RADAR_CANCELLED) {
            radar_start(&radar, radar.start_deg, radar.end_deg, radar.radius_mm);
            show();
        }
    }

}

static void poll_serial(void)
{
    if (!serial_ready) return;
    uint8_t input[128];
    int length = uart_read_bytes(UART_NUM_0, input, sizeof(input), 0);
    for (int i = 0; i < length; ++i) {
        char ch = (char)input[i];
        if (ch == '\r') continue;
        if (ch == '\n') {
            if (!dropping) {
                command[command_length] = '\0';
                handle_command();
            }
            command_length = 0;
            dropping = false;
        } else if (!dropping) {
            if (command_length < sizeof(command) - 1) command[command_length++] = ch;
            else dropping = true;
        }
    }
}

static void poll_button(void)
{
    if (!button_ready || radar.automatic) return;
    int64_t now = esp_timer_get_time() / 1000;
    int raw = gpio_get_level(RADAR_BUTTON);
    if (raw != raw_button) { raw_button = raw; button_changed_at = now; }
    if (now - button_changed_at < BUTTON_DEBOUNCE_MS) return;
    /* A button held during boot must be released before it can act. */
    if (raw && !button_armed) { button_armed = true; stable_button = 1; return; }
    if (!button_armed) return;
    if (stable_button != raw) {
        stable_button = raw;
        if (!raw) { pressed_at = now; long_press = false; }
        else if (!long_press) {
            if (radar.phase == RADAR_WAITING) begin_group();
            else if (radar.phase != RADAR_MEASURING) {
                radar_start(&radar, radar.start_deg, radar.end_deg, radar.radius_mm);
                show();
            }
        }
    }
    if (!stable_button && !long_press && now - pressed_at >= BUTTON_CANCEL_MS) {
        long_press = true;
        radar_cancel(&radar);
        show();
    }
}

void radar_control_init(void)
{
    radar_init(&radar, esp_random());
    radar_start(&radar, radar.start_deg, radar.end_deg, radar.radius_mm);
    gpio_config_t button = {
        .pin_bit_mask = 1ULL << RADAR_BUTTON,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    button_ready = gpio_config(&button) == ESP_OK;
    serial_ready = uart_driver_install(UART_NUM_0, 2048, 0, 0, NULL, 0) == ESP_OK;
    if (!button_ready) ESP_LOGE("RADAR", "No se pudo configurar el pulsador GPIO27");
    if (!serial_ready) ESP_LOGE("RADAR", "No se pudo iniciar la recepcion UART0");
    show();
}

void radar_control_poll(void)
{
    poll_serial();
    poll_button();
    if (esp_timer_get_time() / 1000 - published_at >= 1000) publish();
}

