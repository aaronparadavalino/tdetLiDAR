idf_component_register(
    SRCS
        "main.c"
        "oled_display.c"
        "radar.c"
        "radar_control.c"

    INCLUDE_DIRS
        "."

    REQUIRES
        vl53l0x
        esp_driver_i2c
        esp_driver_gpio
        esp_driver_uart
        esp_hw_support
        esp_lcd
        esp_timer
)
