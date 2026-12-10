# GISRCORP

GISRCORP desarrolla una plataforma de generación de video con IA. La rama `development/gisrcorp` parte del proyecto recuperado en `5968228`, que incluye `aa3dbb7`. La portada conserva los carruseles, la galería y el generador de imágenes de demostración. El estudio de video está en `/studio/`. La compilación sirve estilos, fuentes e iconos desde el mismo sitio.

El modo local usa créditos de prueba y crea clips sintéticos con FFmpeg. Permite revisar el recorrido desde la solicitud hasta la descarga con una cuenta, sin una GPU ni costos de uso de un proveedor.

## Ejecutar en tu equipo

Necesitas Node.js 24 o posterior, npm, `ffmpeg`, `ffprobe` y las fuentes DejaVu Sans. Los ejecutables multimedia deben estar en el `PATH`. FFmpeg debe incluir `libx264` y el filtro `drawtext`.

```sh
npm ci
npm run build
npm start
```

Abre [el estudio local](http://localhost:3000/studio/). La portada está en [la raíz del sitio](http://localhost:3000/). Para modificar la interfaz en desarrollo, usa `npm run dev` y abre la dirección que muestra Vite.

Prueba el recorrido creando una cuenta con datos de prueba, usando la verificación local y solicitando un clip. La verificación acredita 10 créditos de demostración. La configuración inicial es MP4 H.264 de cinco segundos a 24 FPS. La tarifa simulada es un crédito por segundo, con PEN como moneda de referencia.

## Verificación y operación

```sh
npm test
npm run build
```

Para ejecutar la prueba de navegador tras compilar, ejecuta `npm run test:browser`. Usa Chromium instalado por `npx playwright install chromium` o indica una instalación existente con `PLAYWRIGHT_CHROMIUM_EXECUTABLE`.

- [Estado del proyecto y próximos hitos](PROJECT_STATUS.md)
- [Aceptación de la entrega local](ACCEPTANCE_REPORT.md)
- [API y ejemplos de integración](API_DOCUMENTATION.md)
- [Resultados de pruebas](TEST_REPORT.md)
- [Instalación, respaldo y despliegue](DEPLOYMENT_GUIDE.md)
- [Administración local](ADMIN_GUIDE.md)
- [Auditoría de recuperación](RECOVERY_AUDIT.md)
- [Arquitectura de desarrollo](docs/adr/0001-monolito-modular-y-proveedores.md)
- [Infraestructura existente](EXISTING_INFRASTRUCTURE.md)
- [Riesgos, seguridad y privacidad](SECURITY_REPORT.md)
- [Modelo, licencias y pruebas de rendimiento](MODEL_INVENTORY.md), [inventario de licencias](LICENSE_INVENTORY.md) y [benchmarks](BENCHMARK_REPORT.md)
- [Costos de inferencia](GPU_COSTS.md) y [autorizaciones pendientes](OWNER_ACTIONS.md)
