#include <stdint.h>

#include "driver/gpio.h"
#include "driver/i2c_master.h"

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include "esp_err.h"
#include "esp_log.h"
#include "esp_timer.h"

#include "oled_display.h"
#include "proximity.h"
#include "vl53l0x.h"
#include "radar_control.h"


#define I2C_SDA GPIO_NUM_21
#define I2C_SCL GPIO_NUM_22
#define VL53L0X_XSHUT GPIO_NUM_19
#define VL53L0X_ADDRESS 0x29

#define MEASUREMENT_PERIOD_MS 250
#define MEASUREMENT_BUDGET_US 50000
#define SENSOR_IO_TIMEOUT_MS 1000


static const char *TAG = "LIDAR";


void app_main(void)
{
    ESP_LOGI(TAG, "Iniciando escaner LiDAR");

    i2c_master_bus_config_t bus_config = {
        .i2c_port = I2C_NUM_0,
        .sda_io_num = I2C_SDA,
        .scl_io_num = I2C_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };

    i2c_master_bus_handle_t bus = NULL;
    esp_err_t ret = i2c_new_master_bus(&bus_config, &bus);
    if (ret != ESP_OK)
    {
        ESP_LOGE(TAG, "Error creando bus I2C: %s", esp_err_to_name(ret));
        return;
    }

    ret = oled_display_init(bus);
    if (ret != ESP_OK)
    {
        ESP_LOGW(TAG, "OLED no disponible: %s; continuando por consola",
                 esp_err_to_name(ret));
    }
    oled_display_show_status("INICIANDO");

    vl53l0x_t *sensor = vl53l0x_config_with_bus(
        bus,
        VL53L0X_XSHUT,
        VL53L0X_ADDRESS,
        1
    );

    if (sensor == NULL)
    {
        ESP_LOGE(TAG, "Error configurando VL53L0X");
        oled_display_show_status("ERROR SENSOR");
        oled_display_deinit();
        i2c_del_master_bus(bus);
        return;
    }

    /* The SPAD calibration during init can exceed the library default. */
    vl53l0x_setTimeout(sensor, SENSOR_IO_TIMEOUT_MS);

    const char *error = vl53l0x_init(sensor);
    if (error != NULL)
    {
        ESP_LOGE(TAG, "Error inicializando VL53L0X: %s", error);
        oled_display_show_status("ERROR SENSOR");
        vl53l0x_end(sensor);
        oled_display_deinit();
        i2c_del_master_bus(bus);
        return;
    }

    error = vl53l0x_setSignalRateLimit(sensor, 0.1f);
    if (!error) error = vl53l0x_setVcselPulsePeriod(sensor, VcselPeriodPreRange, 18);
    if (!error) error = vl53l0x_setVcselPulsePeriod(sensor, VcselPeriodFinalRange, 14);
    if (error || vl53l0x_i2cFail(sensor)) {
        ESP_LOGE(TAG, "Error configurando largo alcance: %s", error ? error : "I2C");
        oled_display_show_status("ERROR SENSOR");
        return;
    }
    error = vl53l0x_setMeasurementTimingBudget(
        sensor,
        MEASUREMENT_BUDGET_US
    );

    if (error != NULL)
    {
        ESP_LOGW(TAG, "No se pudo aplicar el timing budget: %s", error);
    }

    ESP_LOGI(
        TAG,
        "VL53L0X listo: SDA=%d SCL=%d XSHUT=%d periodo=%d ms",
        I2C_SDA,
        I2C_SCL,
        VL53L0X_XSHUT,
        MEASUREMENT_PERIOD_MS
    );

    radar_control_init();
    int64_t next_measurement = 0;

    while (1)
    {
        radar_control_poll();
        int64_t now = esp_timer_get_time() / 1000;
        if (now < next_measurement) {
            vTaskDelay(pdMS_TO_TICKS(20));
            continue;
        }
        next_measurement = now + MEASUREMENT_PERIOD_MS;
        uint16_t distance_mm =
            vl53l0x_readRangeSingleMillimeters(sensor);

        bool timed_out = vl53l0x_timeoutOccurred(sensor);
        bool i2c_failed = vl53l0x_i2cFail(sensor);

        radar_control_sample(timed_out || i2c_failed || distance_mm > SENSOR_MAX_RANGE_MM ? -1 : distance_mm);

        if (timed_out)
        {
            ESP_LOGW(TAG, "Timeout midiendo VL53L0X");
        }
        else if (i2c_failed)
        {
            ESP_LOGE(TAG, "Error I2C midiendo VL53L0X");
        }
        else if (distance_mm > SENSOR_MAX_RANGE_MM && distance_mm < SENSOR_INVALID_READING_MM)
        {
            ESP_LOGW(TAG, "Distancia fuera de rango (bruta: %u mm)", (unsigned)distance_mm);
        }
        else if (distance_mm >= SENSOR_INVALID_READING_MM)
        {
            ESP_LOGW(TAG, "Distancia fuera de rango");
        }
        else
        {
            ESP_LOGI(TAG, "Distancia = %u mm", (unsigned)distance_mm);
        }

        vTaskDelay(pdMS_TO_TICKS(20));
    }
}
