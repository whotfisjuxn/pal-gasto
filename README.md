# Pa'l Gasto

Aplicación local de finanzas personales en pesos colombianos (COP). Usa HTML5, CSS y JavaScript en el navegador, Node.js con Express para la API y Mongoose para guardar los datos en MongoDB Community Server.

## Iniciar la aplicación

1. Usa Node.js 22 o posterior y comprueba que MongoDB Community Server esté en ejecución. En Windows puedes consultar el servicio con `Get-Service MongoDB` en PowerShell.
2. En la carpeta del proyecto ejecuta:

   ```powershell
   npm install
   npm start
   ```

3. Abre [Pa'l Gasto](http://127.0.0.1:3000). Para reiniciar el servidor automáticamente al editar el código, usa `npm run dev`.

Por defecto, el servidor escucha en `127.0.0.1:3000` y se conecta a `mongodb://127.0.0.1:27017/pal_gasto`. Si necesitas cambiar la conexión de MongoDB o el puerto web, copia `.env.example` a `.env` y ajusta `MONGODB_URI` o `PORT`.

## Usar Pa'l Gasto

- En **Inicio** verás el saldo acumulado de todos tus movimientos y los ingresos y gastos del mes seleccionado.
- En **Movimientos** puedes registrar, editar y eliminar ingresos o gastos y filtrar por mes, tipo o categoría. Escribe montos como `85000` o `85000,50`. Las fechas de los movimientos son días de calendario y la fecha sugerida corresponde a Bogotá.
- En **Categorías** puedes crear, renombrar y eliminar categorías de ingreso o gasto. Para eliminar una categoría en uso, primero reasigna sus movimientos. La aplicación crea las categorías iniciales al arrancar por primera vez.
- En **Resúmenes** puedes consultar el saldo neto del mes, comparar ingresos y gastos y ver su distribución por categoría. El saldo neto es la diferencia entre los ingresos y los gastos del mes.

## Administrar los datos con MongoDB Compass

En MongoDB Compass crea una conexión con la URI `mongodb://127.0.0.1:27017`. Después de iniciar la app, abre la base `pal_gasto` para inspeccionar las colecciones `categorias` y `movimientos`. Si usaste otra base en `MONGODB_URI`, selecciona esa base.

MongoDB muestra `_id` primero en cada categoría, seguido de `nombre`, `clave` y `tipo`. En cada movimiento, `categoria` contiene el identificador de la categoría, `fecha` usa el formato `AAAA-MM-DD` y `monto` guarda un entero en centavos (por ejemplo, 85000,50 COP se guarda como 8500050). Al iniciar, la aplicación migra el campo anterior `montoCentavos` conservando el valor. Usa los formularios de la aplicación para aplicar las validaciones de la API.

## Documentación

- [Guía del proyecto y de uso](docs/Documentacion-del-proyecto-Pal-Gasto.docx)
- [Implementación técnica del frontend, backend y base de datos](docs/Implementacion-tecnica-Pal-Gasto.docx)
