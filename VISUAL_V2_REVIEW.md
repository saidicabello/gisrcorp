# GISRCORP V2 · Revisión visual

La rama `design/gisrcorp-visual-v2` parte de `64b4d00` de `development/gisrcorp`. Antes de editar se compiló esa referencia, pasaron las 14 pruebas de navegador existentes y se registraron capturas de escritorio y móvil con una cuenta sintética. El checkout de desarrollo conservó sus tres cambios locales de documentación. La rama de diseño quedó en un árbol de trabajo separado.

## Propuesta y aplicación

| Superficie | Tratamiento visual |
| --- | --- |
| Portada | La esfera de vidrio y la cinta oscura forman el hero de GISRCORP. La navegación conduce al flujo, al catálogo simulado y a Studio. El proceso, los encuadres, los créditos y las preguntas frecuentes tienen secciones propias. La galería recuperada, el explorador, la encuesta y la maqueta histórica siguen accesibles. |
| Studio | Los selectores gráficos dibujan los encuadres y representan las duraciones y créditos del catálogo existente. Standard y Priority usan emblemas distintos. Las casillas de autorización permanecen explícitas. La vista previa anuncia los estados de la cola y muestra una espera indeterminada durante el procesamiento. Descargar, extender y consultar el original cuando está disponible conservan sus flujos. |
| Billetera y calendario | La navegación separa saldo, recargas, planes, calendario, compras, comprobantes y correos. Las ofertas consultan los importes, la bonificación y el ahorro disponibles. El calendario distingue fechas, saldos, reservas, consumos, vencimientos y equivalencias con los créditos del plan. La duración restante se calcula a partir de las fechas que devuelve el sistema. |
| Biblioteca y cuenta | Las tarjetas presentan proporción, resolución, estado, duración y fecha. La miniatura lleva la etiqueta «Ilustración» y se sirve sin precargar videos. Se renovaron el estado vacío y la presentación de acceso, registro y formularios. |
| Control | Fondo grafito, turquesa, encabezados con una retícula original, indicadores con jerarquía más clara, superficies de tabla diferenciadas y un estado de carga estático. Los gráficos conservan las escalas y los valores originales. Las áreas, los permisos y las operaciones siguen compartiendo el código anterior. |

Studio conserva sus temas e idiomas. Las páginas públicas identifican los clips y las ofertas de la demo como simulados. Se preservaron el logotipo original, los recursos restaurados, el orden de la galería y los tres niveles gráficos.

## Recursos y movimiento

| Archivo en `src/visual-v2/` | Uso | Bytes |
| --- | --- | ---: |
| `orbita.webp` | Ilustración original generada para la portada. Variante de escritorio de 1440 × 810. | 31 926 |
| `orbita-movil.webp` | Recorte original adaptado a móvil de 720 × 678. La etiqueta `picture` selecciona una sola variante para cada ancho inicial. | 22 136 |
| `emblemas.svg` | Siete emblemas vectoriales reutilizados por los créditos y planes. | 2 134 |
| `visor.svg` | Ilustración del visor y de las miniaturas de biblioteca. | 1 278 |
| `reticula.svg` | Ilustración técnica de la entrada y los encabezados de Control. | 878 |
| **Total añadido** | **Dos WebP y tres SVG autoservidos** | **58 352** |

Se usan transiciones de color, selección y opacidad, un indicador de espera animado por transformación y las seis partículas ambientales como máximo del modo Alto. Los carruseles mantienen 38 s hacia arriba y 45 s hacia la izquierda. Las pruebas comprobaron la pausa fuera de pantalla y en pestañas ocultas y el modo de movimiento reducido. La espera animada de Studio se pausa al ocultar la pestaña. El modo Bajo simplifica el fondo y prescinde de partículas. La preferencia de movimiento reducido conserva los carruseles en modo estático y desplazable. Se incorporaron cero dependencias y cero videos decorativos.

## Alcance técnico y evidencia

Los commits `7aea276` y `29b27f9` incorporan la portada y los recursos, y el rediseño de Studio y Control. El commit de revisión añade las pruebas y documentación. El listado exacto de archivos se puede consultar con:

```sh
git diff --name-status 64b4d00..HEAD
```

- HTML de las tres rutas, estilos de diseño, presentación y textos de Studio, presentación y gráficos de Control e importación del CSS de portada.
- La prueba de galería conserva su lista de recursos permitidos y añade únicamente las dos variantes del hero. Una prueba adicional comprueba los selectores gráficos con la cotización del servidor, las autorizaciones desmarcadas de inicio, la confirmación y las asignaciones de créditos Priority para los días actual y futuros.
- La revisión de Git contra `64b4d00` deja intactos `server/`, las migraciones, scripts, dependencias, activos recuperados y archivos de Railway y Docker. Los cambios de frontend reutilizan los endpoints, campos y respuestas existentes.
- Las capturas comparativas de portada, Studio, calendario y Control se entregan con la comparación de transferencia. Las capturas usan datos sintéticos. Biblioteca, acceso, recuperación, MFA, operaciones comerciales y configuración fiscal se recorrieron en las pruebas de navegador existentes.

La entrega se conserva en la rama de diseño. La revisión fue local. [Resultados de pruebas y limitaciones](TEST_REPORT.md#rediseño-visual-v2)
