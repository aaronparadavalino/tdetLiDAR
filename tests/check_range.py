"""Compara 30 lecturas del firmware de largo alcance con una distancia conocida."""
import argparse
import json
import re
import statistics
import time

import serial


def check(port, reference):
    deadline = time.monotonic() + 25
    valid = []
    total = 0
    limit = None
    while total < 30 and time.monotonic() < deadline:
        line = port.readline().decode(errors="replace").strip()
        if line.startswith("RADAR "):
            try:
                limit = json.loads(line[6:]).get("maxRange")
            except ValueError:
                pass
        if limit is None:
            continue
        # Include hardware-valid raw distances above the display limit: clipping
        # them here would bias the calibration precisely at the endpoint.
        match = re.search(r"LIDAR: Distancia (?:= |fuera de rango \(bruta: )(\d+) mm", line)
        if match:
            valid.append(int(match[1]))
        elif not any(text in line for text in
                     ("Distancia fuera de rango", "Timeout midiendo", "Error I2C midiendo")):
            continue
        total += 1
    if total < 30:
        raise SystemExit(f"Prueba incompleta: {total}/30 lecturas del firmware de largo alcance.")
    tolerance = max(20, reference * 0.05)
    hits = sum(abs(mm - reference) <= tolerance for mm in valid)
    print(f"Referencia {reference} mm; límite {limit} mm; válidas {len(valid)}/30.")
    if valid:
        print(f"Mínimo {min(valid)}, mediana {statistics.median(valid)}, máximo {max(valid)} mm.")
    print(f"Dentro de ±{tolerance:g} mm: {hits}/30. Criterio de la demo: al menos 27/30.")
    return hits >= 27


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference_mm", type=int)
    parser.add_argument("--port", default="COM3")
    args = parser.parse_args()
    if args.reference_mm <= 0:
        parser.error("La distancia de referencia debe ser positiva.")
    sensor = serial.Serial(port=None, baudrate=115200, timeout=0.5)
    sensor.dtr = sensor.rts = False
    sensor.port = args.port
    with sensor:
        raise SystemExit(0 if check(sensor, args.reference_mm) else 1)
