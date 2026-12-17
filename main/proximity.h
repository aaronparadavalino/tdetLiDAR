#pragma once

/* Visual scale only: the measured distance is never offset or rescaled. */
#define PROXIMITY_NEAR_MM 19
#define PROXIMITY_FAR_MM 300
#define PROXIMITY_ALERT_MM 50
#define PROXIMITY_BLINK_HALF_PERIOD_MS 500

/* Reject the known 8190/8191 error readings and the 65535 timeout value. */
#define SENSOR_INVALID_READING_MM 8190
/* Operating limit from the sensor face; nominal until checked against a target. */
#define SENSOR_MAX_RANGE_MM 2000

_Static_assert(PROXIMITY_FAR_MM > PROXIMITY_NEAR_MM,
               "The proximity scale must have a positive span");
_Static_assert(PROXIMITY_BLINK_HALF_PERIOD_MS > 0,
               "The blink half-period must be positive");
