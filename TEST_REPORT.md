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

## Preparación de Railway, PostgreSQL y RunPod

| Prueba local | Resultado |
| --- | --- |
| Vite y Node.js | Compilación correcta y 60 pruebas aprobadas. Se verificaron la autorización de reproducción, descarga y `HEAD`, la cotización comercial y los bloqueos de los flujos de prueba en modo piloto. |
| Chromium | 10 pruebas de regresión aprobadas. Tras ajustar los controles piloto, volvieron a pasar las dos pruebas de acceso. Un ensayo con respuestas sintéticas confirmó la selección de 30 segundos en 3:4, la cotización en PEN y el acceso con TOTP sin registro ni recuperación de demostración. |
| PostgreSQL 17 local | Pasaron dos pruebas de integración con conexiones independientes y una prueba HTTP completa de cuenta, video, créditos, pagos de prueba y propiedad de resultados. Se verificó el rol restringido y se restauró una copia de `pg_dump` en una base separada. Dos ejecuciones de la acreditación piloto produjeron un único abono de cinco créditos. |
| Almacenamiento privado | El cliente simulado cubrió firma, relectura y SHA-256, reintentos y borrado. La aplicación comprobó propiedad antes de generar el redireccionamiento y registró el ACK al Pod después de aceptar el resultado durable. |
| Worker de GPU Pods | Cinco pruebas del contrato local. Se ejecutaron el gateway y FFprobe con clips sintéticos y un ComfyUI simulado. Se verificaron autenticación, recuperación tras desconexión, idempotencia del ACK y despacho de 720 fotogramas para un perfil autorizado de 30 segundos. |
| Docker | La imagen final arrancó como usuario sin privilegios en un contenedor sin acceso a red externa. `/`, `/studio/`, `/api/v1/config` y `/api/v1/health/ready` devolvieron 200. Se verificó FFprobe. La compilación local usó la CA del proxy para resolver npm. |

Para repetir la prueba HTTP con PostgreSQL, apunta `GISRCORP_TEST_HTTP_DATABASE_URL` a una base vacía de prueba y ejecuta el caso que empieza por `HTTP demo verifies accounts` en `tests/app.test.mjs`. Las pruebas de concurrencia y el procedimiento de recuperación están en la guía de PostgreSQL. [Guía PostgreSQL](POSTGRESQL.md)

Quedan por comprobar Railway Trial, PostgreSQL y Bucket gestionados, y la instalación e inferencia en una A40. La consulta al inventario de Hugging Face recibió un 403 del proxy local. Se mantuvo el entorno aislado y se usaron únicamente datos sintéticos.

## Fase financiera 1

| Verificación local | Resultado |
| --- | --- |
| Node.js | 39 pruebas focalizadas aprobadas sobre finanzas, acceso, trabajos, pagos y copias. Se verificó una acreditación, un voucher y una notificación ante aprobaciones repetidas, además del rechazo de descargas ajenas. |
| PostgreSQL 17 | Pasaron las cinco pruebas del archivo financiero. Se verificaron los flujos HTTP con PostgreSQL y la reanudación de un envío con dos conexiones independientes. El caso de recuperación de un historial anterior usó SQLite. |
| Chromium | Pasaron siete pruebas de estudio, acceso y finanzas. En un ancho móvil de 390 px se abrió el correo de recarga y se descargó el adjunto PDF desde la cuenta. |
| Recuperación y PDF | SQLite restauró el voucher con los mismos bytes y sin los enlaces de recuperación de la copia anterior. Se comprobó un PDF A4 de una página con el logotipo y el aviso de documento interno. |
| Correo | Se verificaron cinco plantillas, la coincidencia byte a byte del adjunto, el reintento persistente, la deduplicación, el bloqueo de un destinatario que perdió la verificación y el contrato de Resend con respuestas simuladas. |
| Vista privada | En el puerto 3000 se comprobó el inicio de sesión con cookie segura, el acceso al voucher y los cinco correos de ejemplo. La API devolvió 401 al consultar el historial y la bandeja sin sesión. |

Las verificaciones se ejecutaron con datos sintéticos. Queda pendiente comprobar Resend con credenciales y remitente autorizados y establecer la confirmación de entrega en el buzón del cliente.

## Fase financiera 2 · GISRCORP Control

| Verificación | Resultado |
| --- | --- |
| Node.js y SQLite | 35 pruebas focalizadas aprobadas. Cubren acceso de propietario y contador, TOTP y recuperación de un solo uso, alertas simuladas, idempotencia, aislamiento de clientes y conciliación, además de las regresiones de autenticación, créditos, pagos, vouchers, correo y copias. |
| PostgreSQL 17 | Pasó el flujo de Control en una base local y cinco pruebas financieras en una base independiente. Las migraciones se aplicaron sin inventar operaciones históricas. Una copia `pg_dump` se recuperó en otra base y se consultaron sus asientos, vouchers, roles y justificantes. |
| Restauración de SQLite | Pasó la prueba de copia, restauración y lectura del libro y de los vouchers. Se conservó la membresía del propietario. |
| Chromium | Pasaron los dos casos focalizados. Control inicia sesión con MFA, descarga un XLSX en escritorio y navega en 390 px. El caso de regresión abre el correo simulado del Estudio y descarga su voucher. |
| Vista previa privada | Se verificó en el puerto 3000 el rechazo anónimo, el acceso de propietario con cookie segura, tres vouchers y una exportación XLSX. |

Durante el desarrollo se corrigieron la recreación de un índice al abrir SQLite restaurado y el desborde de la barra de navegación en móvil. La primera prueba combinada de PostgreSQL compartía la cola entre dos conjuntos de datos sintéticos. Las ejecuciones finales usaron bases separadas. [Operación de Control](CONTROL_GUIDE.md)

## Fase 2.1 · GISRCORP Control

| Verificación | Resultado |
| --- | --- |
| SQLite y Node.js | 37 pruebas focalizadas aprobadas. Tras ampliar las tendencias y la cobertura de exportación volvieron a pasar las tres de Control. Se verificaron la revocación de sesiones y factores anteriores, los permisos, la ficha de cliente, la conciliación, el margen, el simulador y la igualdad de importes entre CSV y XLSX. |
| PostgreSQL 17 local | Pasaron las tres pruebas de Control en una base desechable con la migración 008. Se comprobaron los filtros, el historial y las exportaciones sobre PostgreSQL. |
| Chromium | Pasaron los dos casos de Control y Finanzas del Estudio. Se comprobó la cascada de saldos, el inicio de sesión con MFA, la descarga de XLSX y la navegación a 390 px. |
| Vista previa privada | Se recorrieron los once módulos del puerto 3000 con una sesión de propietario revocada al terminar. La demo tenía 17 clientes sintéticos y 13 vouchers en la primera página del período anual. La consola no registró errores de JavaScript y no hubo desborde horizontal a 390 px. |

Las primeras ejecuciones detectaron que SQLite preparaba una consulta antes de inicializar su tabla y que una prueba de rotación intentaba autenticarse dentro de la ventana de limitación. Se corrigieron el orden de inicialización y el reloj de la prueba. Las ejecuciones finales pasaron con el límite de autenticación activo. La validación usó datos sintéticos y proveedores simulados. [Conciliación y cifras de referencia](CONTROL_FINANCE_CHECK.md) · [Guía de Control](CONTROL_GUIDE.md)

## Fase 3 · GISRCORP Payments

| Verificación | Resultado |
| --- | --- |
| SQLite y Node.js | 70 pruebas aprobadas en la suite completa. La prueba del motor cubrió aprobación, fondos insuficientes y rechazo por seguridad, autenticación y captura diferenciadas, cancelación, expiración, evento fuera de orden, firma y valores inválidos, reintentos concurrentes, reinicio, privacidad y coincidencia CSV/XLSX. |
| Crédito, voucher, correo y libro | Cada confirmación produjo un abono, un asiento y un voucher. La caída simulada del correo conservó el saldo y los documentos, y las pruebas de finanzas verificaron el reintento persistente. |
| Ajustes | Se comprobó la devolución parcial y total, el contracargo, la disputa, el paso a revisión con reserva posterior, la comisión versionada y la discrepancia entre abono y neto esperado. |
| PostgreSQL 17 local | Pasaron las dos pruebas del archivo de Payments, incluido el flujo persistente en PostgreSQL con reinicio. Pasaron también las tres pruebas focalizadas de Control en una base independiente. |
| Chromium | 12 pruebas aprobadas. Incluyen compra, autenticación adicional, voucher y correo en 390 px, el panel de pagos en escritorio y móvil, y la regresión de la portada, sus tres perfiles gráficos, el Estudio y Control. |
| Vista previa privada | Se comprobó el puerto 3000 con autenticación de cliente y propietario, cookies seguras y acceso anónimo denegado al motor. Con 24 órdenes sintéticas sembradas se verificaron las series de cinco meses. Se ejecutaron un rechazo y una aprobación, se leyó el PDF, se comprobó el correo y se exportó el asiento vinculado. |
| Mercado Pago | El adaptador aislado pasó las pruebas de transporte simulado, importe, moneda, comercio, referencia, captura y rechazo de respuesta de modo real. No se usó una cuenta de pasarela. |

Las primeras ejecuciones detectaron una referencia de justificante incorrecta en SQLite, una regresión de compatibilidad del callback sin cuerpo, la falta de actualización inmediata de saldo en el Estudio y selectores Playwright ambiguos. Las correcciones pasaron las ejecuciones finales. Quedan por validar los webhooks, extractos y condiciones de un sandbox externo autorizado. [Guía y fuentes oficiales](PAYMENTS_GUIDE.md)

## Fase 4 · GISRCORP Billing

| Verificación | Resultado |
| --- | --- |
| SQLite y Node.js | 73 pruebas aprobadas. Billing probó boleta y factura, reglas por emisor y fecha, UIT histórica, límites exactos de 15, 300 y 1700 UIT, redondeo inclusivo y exclusivo, acceso privado y bloqueo de emisión real. |
| PostgreSQL 17 local | Pasaron las tres pruebas del archivo de Billing. El flujo persistente usó PostgreSQL y comprobó numeración, reclamo de la cola desde conexiones independientes e integridad después de reiniciar la API. |
| Navegador | Pasaron 13 casos en Chromium. Se comprobó la factura sintética en 390 px, el perfil guardado, XML, cálculo RMT y configuración en escritorio. Después de añadir alertas y accesos desde otras vistas se repitieron los dos casos focalizados de Billing y Control. |
| Integridad y recuperación | La cola retomó un fallo simulado con el correlativo original. Una confirmación repetida creó un comprobante y un abono. El PDF y su SHA-256 se conservaron en una restauración SQLite con la clave aparte. |
| Ajustes y privacidad | Pasaron la devolución parcial, revisión, notas de crédito y débito, rechazo simulado, separación de vouchers, acceso de terceros denegado, evolución por fecha y coincidencia CSV/XLSX. Se verificó que el recordatorio simulado se registra una vez. |
| Vista privada | Se comprobaron las dos áreas en el puerto 3000 con sesión segura. La demo contiene 18 documentos sintéticos, estados favorables y rechazados, informes internos, gastos, notas y alertas. |

Los primeros ensayos corrigieron el conteo de campos de gastos y calendario y la secuencia de cierre para el respaldo de SQLite. La prueba entre dos conexiones síncronas SQLite en un mismo proceso provocó un bloqueo; la demo utiliza una sola conexión escritora y la concurrencia entre instancias se comprobó con PostgreSQL. La normativa y el canal fiscal permanecen pendientes de validación. [Guía de Billing](BILLING_GUIDE.md) · [Matriz de fuentes](BILLING_SOURCES.md)

## Fase 5 · Railway staging

### Compatibilidad del Dockerfile con Railway

Se verificó que `railway.toml` apunta a `Dockerfile`, que ese archivo carece de instrucciones `RUN --mount` y que transfiere los archivos de ejecución mediante `COPY --from`. El build directo se detuvo por falta de confianza en la CA del proxy local. La imagen compiló con un Dockerfile temporal que añadió esa CA solo a `npm ci` y mantuvo activa la validación TLS.

El motor Docker local agotó el espacio al duplicar el sistema de archivos para `docker run`. Se exportó la imagen y se ejecutó su sistema de archivos en un entorno aislado sin acceso a red externa. Se verificaron Node.js 24.22.3 con UID 1000, el puerto dinámico 3210, el comando de healthcheck de la imagen, las rutas `/`, `/studio/` y `/control/`, los archivos de ejecución y las fuentes DejaVu. El proveedor simulado generó un MP4 HD de 5 segundos con FFmpeg y lo validó con FFprobe. Quedó pendiente ejecutar la compilación en el constructor de Railway.

| Verificación | Resultado |
| --- | --- |
| Node.js y SQLite | 75 pruebas aprobadas en la ejecución general. El escenario de PostgreSQL se omitió en esa ejecución y se comprobó por separado. |
| PostgreSQL 17.12 local | Pasaron las tres pruebas del archivo de staging, incluido el flujo con un rol sin DDL, autenticación de staging, MFA, recargas concurrentes, boleta, factura, vouchers, asientos, exportación y persistencia después de reemplazar el directorio local. El SQL aplicó y verificó 11 migraciones en una base vacía y repitió la operación sin duplicarlas. |
| Copia y restauración | La restauración de `pg_dump` en otra base conservó 3 usuarios sintéticos, 2 órdenes, 2 vouchers, 2 asientos, 2 artefactos de Billing y el registro de tamaño de un video. Se reaplicaron las concesiones del rol limitado. |
| S3 emulado | Usando SDK AWS y firmas calculadas en local se probaron los estilos virtual y por ruta. La integración envió el MP4, releyó bytes y SHA-256, rechazó a otra cuenta y generó la redirección privada del titular. No se probó el servicio Railway. |
| Chromium | Pasaron las 13 regresiones. Se verificó por separado **Control → Infraestructura** a 390 px en la vista privada vigente, con medición de SQLite y estados de simulación. |
| Docker local | La imagen compiló. Se ejecutó con los parámetros de 2 CPU y 1 GiB, sin red externa y con el puerto dinámico de prueba 3210. Node corrió con UID 1000 y generó y sirvió un MP4 mediante FFmpeg. La imagen local ocupa 740 MB y el proceso Node.js registró unos 89 MiB de RSS en reposo. El cgroup visible reportó 8 GiB, así que esta prueba no acredita un tope efectivo de 1 GiB ni el pico durante una generación en Railway. |
| Secretos | Se comprobó el archivo privado de prueba con modo 0600 y valores de 32 bytes distintos. El frontend compilado quedó libre de las variables y valores sintéticos inspeccionados. El perfil rechaza claves ausentes o mal formadas, un rol propietario y adaptadores reales. |

En los primeros intentos el disco local se agotó durante Docker y Chromium. La limpieza de artefactos regenerables permitió completar la compilación y las regresiones. La aserción inicial de redirección se ajustó al contrato existente HTTP 307. La cuenta Railway, sus referencias, la política del Bucket y las mediciones efectivas del Trial siguen pendientes de verificación. [Guía y fuentes de Railway](RAILWAY_STAGING.md)

## Consolidación comercial

| Entorno | Resultado |
| --- | --- |
| Línea base `9690dd7` | 75 pruebas aprobadas y una omitida por requerir PostgreSQL. |
| Node.js 24.22.3 con SQLite | 83 aprobadas, una omitida por requerir PostgreSQL y ningún fallo. Se verificaron idempotencia, devolución, compra versionada, renovación anticipada, reserva rechazada si cambió la cotización, cola, caducidad, permisos, catálogo y lectura privada de archivos. |
| PostgreSQL 18.7 Debian x86_64 | Nueve pruebas focalizadas aprobadas, incluida la regresión de staging con `gisrcorp_app` y transporte S3 emulado. Se omitió el caso de migración escrito para SQLite y se verificó la migración PostgreSQL por separado. |
| Migraciones y recuperación | La base anterior registraba 11 migraciones. Tras aplicar 012 y 013 conservó el saldo, la reserva, una orden, un voucher y una generación en formato histórico. La cartera nueva operó con el rol restringido. `pg_dump` y `pg_restore` en otra base conservaron lotes, reservas, calendario, órdenes, vouchers y generaciones. Se comprobaron permisos de lectura y escritura mínimos y ausencia de DDL o actualización del libro de créditos por el rol. |
| Payload para la terminal privada | La expansión de base64 y gzip produjo el mismo SQL. Se ejecutó el comando completo dos veces en una base local `railway`, con 13 migraciones verificadas en ambas ejecuciones. |
| Chromium | 14 pruebas aprobadas con un build limpio. Se verificaron catálogo y calendario móvil, Control, personal, Billing, MFA, reproducción, descarga, vouchers y los tres niveles gráficos. |

En el ensayo inicial de extensión, el archivo concatenado contenía 240 fotogramas pero su contenedor informaba 9,958 segundos. Se estabilizaron las marcas de tiempo a 24 FPS y se comprobó la extensión exacta de 10 segundos con FFprobe. En Control se reutilizó la configuración del mock y se añadió la dimensión de cada formato que la vista de Billing esperaba. El caso de navegador afectado pasó en la verificación final. El motor y el Bucket de Railway, así como el modelo de GPU, quedaron fuera de esta ejecución local. [Alcance y recuperación](COMMERCIAL_CONSOLIDATION.md)

## Rediseño visual V2

| Verificación | Resultado |
| --- | --- |
| Referencia `64b4d00` | Compilación correcta y 14 pruebas de navegador aprobadas antes de editar. |
| Compilación del diseño | Vite compiló las tres entradas. Cero dependencias nuevas. |
| Chromium 156 en Debian | 15 pruebas aprobadas. Se preservaron las 14 existentes y el caso nuevo aprobó la selección visual de Priority, la cotización de 10 s con cinco créditos, la confirmación y la reserva repartida entre tres días, así como calendario, planes, filtros e inglés. La prueba nueva pasó también contra la compilación final tras una limpieza interna de presentación. |
| Node.js 24 | 83 pruebas aprobadas. El caso dependiente de una base PostgreSQL de staging se omitió en esta ejecución local. |
| Adaptación | Revisiones a 320, 360, 390, 768, 1024, 1440, 1920, 2560 y 3840 px. Se verificaron portada, Studio y Control en perfiles táctiles y de escritorio. El perfil iPhone 13 se emuló con Chromium. WebKit no estaba disponible y su descarga recibió HTTP 403. Safari nativo y teléfonos físicos quedan pendientes de verificación. |
| Activos y movimiento | Capturas locales sin solicitudes a otros orígenes ni errores de JavaScript. La prueba de galería validó el logo y el manifiesto, acotó las partículas de Alto y comprobó la pausa de carruseles y movimiento reducido. |
| Integridad de Git | Sin diferencias en backend, migraciones, dependencias, medios originales, Docker o Railway frente al commit base. |

### Transferencia inicial medida

Se midió `PerformanceResourceTiming.transferSize` para recursos de `/assets/` en Chromium al cargar cada vista desde el servidor local con una sesión sintética. Las cifras incluyen las cabeceras de esos recursos. El resultado corresponde al primer encuadre y a la carga diferida del navegador. El peso de la galería al recorrerla completa, la transferencia en Railway y los FPS en dispositivos físicos no se midieron.

| Vista | Antes | Después |
| --- | ---: | ---: |
| Portada, 1440 px | 2 096 011 B | 455 626 B |
| Portada, 390 px | 417 499 B | 445 836 B |
| Studio | 86 935 B | 113 650 B |
| Control | 275 315 B | 280 583 B |

La mayor reducción se observa en escritorio porque la galería queda debajo de las primeras secciones y sus imágenes conservan la carga diferida. En móvil la portada creció aproximadamente 28 kB con la nueva ilustración y la composición. Los WebP y SVG del rediseño suman 58 352 B y se cargan según la vista. La primera corrida posterior al rediseño detectó que la lista de prueba de la galería todavía desconocía las variantes de portada. Se añadieron sus dos rutas acotadas y la comprobación original pasó. [Inventario y comparación](VISUAL_V2_REVIEW.md)
