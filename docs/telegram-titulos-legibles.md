# Títulos más completos para nuevas ofertas

El formateador conserva hasta 130 caracteres en los títulos generales antes de preparar el mensaje. El límite protege el espacio del precio y los cupones; los nombres más largos pueden seguir abreviándose. Las reglas específicas de algunos productos se mantienen. El mismo título se utiliza en los datos compartidos con la web.

La mejora afecta a nuevas publicaciones procesadas por los flujos de GitHub configurados; no modifica mensajes ya publicados ni garantiza recuperar información que una fuente ya haya recortado.

## Desactivar o recuperar

En las variables del repositorio de GitHub, establecer `OFFER_EXTENDED_TITLES` en `false` vuelve a los límites anteriores en las siguientes ejecuciones de los flujos de publicación y de vista previa. Eliminarla o ponerla en `true` vuelve a activar la mejora. Esto no es una credencial. Para deshacer el cambio de código, revertir el commit de esta tarea.

## Comprobaciones

Ejecutar `node --test tests/aliexpress-offers.test.mjs tests/telegram-caption-quality.test.mjs tests/automation-schedule.test.mjs` y después `npm test`. No se envían mensajes reales durante esas pruebas.
