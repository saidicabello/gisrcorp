# Informe de pruebas de GISRCORP

La verificación de la entrega local se ejecutó en Linux, con Node.js 24.22.3, Vite 8.4.2, Chromium 156 y FFmpeg 7.1.5. Los commits de código `5895f5f` y `3973176` corresponden a esta entrega. Se utilizaron cuentas, cobros y solicitudes sintéticos. Los procesos de prueba usaron directorios SQLite y multimedia temporales separados.

## Resultados

| Verificación | Resultado | Evidencia |
| --- | --- | --- |
| Instalación y compilación | Aprobadas | `npm ci` en un directorio limpio a partir del lock. `npm run build` generó la portada, el estudio y los avisos de las fuentes e iconos incluidos. |
| Pruebas automáticas de Node.js | 40 aprobadas | Incluyen HTTP y autenticación, aislamiento entre cuentas, créditos, cola persistente y moderación, pagos de prueba, cinco casos de respaldo, contratos de proveedores simulados y 126 combinaciones de resolución del proyecto recuperado. |
| Pruebas de Chromium | 6 aprobadas | Portada y preferencias, cinco tamaños de pantalla, alta y flujo de video completo, recarga simulada, recuperación del enlace y privacidad, administración con MFA y controles heredados fijos y flotantes. |
| Video de prueba | Cinco formatos verificados | FFprobe confirmó MP4 H.264, 24 FPS, cinco segundos y las dimensiones de cada perfil. Chromium reprodujo y descargó el formato vertical como parte del flujo de la cuenta. |
| Copia y recuperación | Aprobadas | Se restauraron SQLite y un MP4 de prueba en un directorio nuevo. Se comprobó el rechazo a alteraciones en los archivos y a la sobrescritura de un destino. |
| Auditoría de dependencias | Cero avisos reportados | `npm audit` terminó con código 0 en el lock verificado. El escaneo del contenido para Git comprobó patrones de claves privadas y tokens comunes. |
| Desarrollo Vite | Aprobado | La cotización funciona a través del proxy desde el mismo origen. El servidor rechaza otros orígenes de escritura y el acceso a los módulos privados del backend. |

La prueba adaptable cubrió 320, 390, 768, 1024 y 1440 píxeles en ambas entradas. Los controles de imágenes del proyecto recuperado se comprobaron en 390 y 1440 píxeles. El flujo de video comprobó que las solicitudes del navegador se mantuvieron en el origen local. La revisión visual anterior de la rama recuperada y sus limitaciones se conservan en la [auditoría de recuperación](RECOVERY_AUDIT.md).

La corrida de cobertura de cola y pagos ejecutó 21 casos. `server/jobs.mjs` obtuvo 96,47 % de líneas y 90,48 % de ramas, y `server/payments.mjs` obtuvo 95,03 % de líneas y 82,89 % de ramas. La cobertura de líneas del conjunto ejecutado fue de 96,25 %. Estos porcentajes corresponden a esos módulos y esa corrida.

## Reproducción

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
node --test --experimental-test-coverage tests/jobs.test.mjs tests/payments.test.mjs
```

Si ya hay Chromium instalado, indica su ruta mediante `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. Los requisitos de FFmpeg y el comando para repetir las cinco codificaciones locales están en el [informe de benchmarks](BENCHMARK_REPORT.md).

## Validaciones comerciales pendientes

Siguen pendientes la inferencia y facturación en RunPod, compatibilidad del workflow y el modelo seleccionados, inventario privado de Hugging Face, pasarela externa de sandbox, entrega real de correo, moderación de entradas y resultados en staging, pruebas de carga y restauración en infraestructura compartida. La configuración de GitHub Actions está en el repositorio y su ejecución remota queda fuera de la verificación local.

## Regresión visual y rendimiento

La compilación de `dc934b1` y sus 43 casos de Node.js pasaron. Los diez casos de Chromium se verificaron en la corrida de regresión y en la ejecución específica de Explorar, completada tras corregir los nombres accesibles. Se comprobaron los niveles Bajo, Medio y Alto, sus preferencias persistentes, la pausa por visibilidad, el desplazamiento con teclado bajo movimiento reducido, los ciclos de los carruseles, los marcadores del manifiesto, la confirmación de edad y la navegación de Explorar. También se verificaron por separado el arrastre y el redimensionado del panel flotante en el puerto 3000. Los flujos de estudio, administración, créditos y video privado pasaron sus casos de regresión.

Se conservan los datos y las condiciones de la medición frente a `df0caf8`. [Informe comparativo de la portada](PERFORMANCE_REPORT.md)

## Restauración del ZIP de imágenes

Pasaron las 44 pruebas de Node.js y las 10 de Chromium. Se verificaron las correspondencias por posición, las proporciones de los JPEG, la carga diferida, el logotipo, las galerías y Explorar. Los recursos de las variantes restringidas quedaron fuera de la compilación. Se comprobaron por HTTP las 25 rutas JPEG de un build aislado. [Inventario de restauración](ASSET_RESTORATION_REPORT.md)
