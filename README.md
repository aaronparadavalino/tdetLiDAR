# LiDAR 2D con ESP32 y VL53L0X

Firmware para un radar LiDAR 2D basado en ESP32 y VL53L0X. El sistema mide
distancias por posiciones angulares, muestra el estado en una pantalla OLED y
expone un panel web local para controlar el barrido, consultar el mapa y
exportar las lecturas por USB.

El firmware está preparado para ESP-IDF y la interfaz `LiDAR-UI` usa HTML,
CSS y JavaScript del navegador con Web Serial. El proyecto admite barridos
manuales y automáticos, muestras múltiples por posición y cálculo de puntos
respecto al centro de giro.

## Requisitos

- ESP-IDF 6.1.1 o compatible con ESP32.
- Python y las herramientas de ESP-IDF instaladas.
- Node.js 22 o superior para ejecutar la interfaz y sus pruebas.
- Una placa ESP32, un sensor VL53L0X y, opcionalmente, una OLED SSD1306.
- Chrome o Edge de escritorio para la conexión USB desde el navegador.

## Estructura

```text
main/                 Firmware del radar y control de la OLED
components/vl53l0x/   Componente ESP-IDF del sensor
LiDAR-UI/             Servidor local, interfaz web y pruebas JavaScript
tests/                Pruebas de la lógica del radar
```

## Instalación del firmware

1. Instala ESP-IDF y activa su entorno.
2. Conecta la placa por USB.
3. Desde la raíz del repositorio, selecciona el objetivo ESP32 y compila:

```powershell
idf.py set-target esp32
idf.py -B build-windows build
```

Para grabar la placa, sustituye `COM3` por el puerto que corresponda:

```powershell
idf.py -B build-windows -p COM3 flash
```

El monitor serie se puede abrir con:

```powershell
idf.py -B build-windows -p COM3 monitor
```

La consola usa 115200 baudios. Cierra el monitor antes de conectar el panel
web al mismo puerto USB.

## Conexiones principales

| ESP32 | VL53L0X | OLED SSD1306 |
|---|---|---|
| 3V3 | VIN/VCC | VCC |
| GND | GND | GND |
| GPIO21 | SDA | SDA |
| GPIO22 | SCL | SCL |
| GPIO19 | XSHUT | — |

El pulsador opcional se conecta entre GPIO27 y GND. El sensor usa la dirección
I²C `0x29` y la OLED se busca en `0x3C` y `0x3D`.

## Ejecutar LiDAR-UI

Desde la carpeta `LiDAR-UI` ejecuta:

```powershell
npm run dev
```

Después abre [http://localhost:8080](http://localhost:8080) en Chrome o Edge.
Pulsa **Conectar USB** y selecciona el puerto de la placa. Solo una aplicación
puede utilizar el puerto serie al mismo tiempo.

El lanzador de Windows también está disponible en
`LiDAR-UI/launch-lidar2d.cmd`.

## Pruebas

Pruebas del panel web:

```powershell
cd LiDAR-UI
npm test
```

Pruebas de la lógica C, si hay un compilador GCC disponible:

```powershell
gcc -std=c11 -Wall -Wextra -Werror -I main main/radar.c tests/radar_test.c -o tests/radar_test.exe
tests\radar_test.exe
```


