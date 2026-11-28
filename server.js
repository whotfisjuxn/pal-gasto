import express from 'express';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';

const types = ['ingreso', 'gasto'];
const categorySchema = new mongoose.Schema({
  nombre: { type: String, required: true, maxlength: 45 },
  clave: { type: String, required: true },
  tipo: { type: String, required: true, enum: types },
}, { collection: 'categorias', versionKey: false });
categorySchema.index({ tipo: 1, clave: 1 }, { unique: true });

const movementSchema = new mongoose.Schema({
  descripcion: { type: String, required: true, maxlength: 100 },
  monto: { type: Number, required: true, min: 1, max: 99_999_999_999, validate: Number.isSafeInteger },
  tipo: { type: String, required: true, enum: types },
  categoria: { type: mongoose.Schema.Types.ObjectId, ref: 'Categoria', required: true },
  fecha: { type: String, required: true, validate: validDate },
}, { collection: 'movimientos', timestamps: true, versionKey: false });
movementSchema.index({ fecha: -1, _id: -1 });
movementSchema.index({ categoria: 1 });

const Category = mongoose.model('Categoria', categorySchema);
const Movement = mongoose.model('Movimiento', movementSchema);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ error: 'La base de datos no está disponible.' });
  next();
});

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function validDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validId(value) {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
}

function requireId(value) {
  if (!validId(value)) fail(400, 'El identificador no es válido.');
  return value;
}

// Serialize reference checks with writes in the local Express process.
let pendingReferenceWrite = Promise.resolve();
function writeWithCategory(operation) {
  const result = pendingReferenceWrite.then(operation);
  pendingReferenceWrite = result.catch(() => {});
  return result;
}

function readCategory(body, includeType) {
  const nombre = typeof body?.nombre === 'string' ? body.nombre.trim().replace(/\s+/g, ' ') : '';
  if (!nombre || nombre.length > 45) fail(400, 'Escribe un nombre de hasta 45 caracteres.');
  const fields = { nombre, clave: nombre.normalize('NFKC').toLocaleLowerCase('es') };
  if (includeType) {
    if (!types.includes(body.tipo)) fail(400, 'Selecciona ingreso o gasto.');
    fields.tipo = body.tipo;
  }
  return fields;
}

async function readMovement(body) {
  const { tipo, categoria, monto, fecha } = body ?? {};
  const descripcion = typeof body?.descripcion === 'string' ? body.descripcion.trim() : '';
  if (!descripcion || descripcion.length > 100) fail(400, 'Escribe una descripción de hasta 100 caracteres.');
  if (!types.includes(tipo)) fail(400, 'Selecciona ingreso o gasto.');
  if (!Number.isSafeInteger(monto) || monto < 1 || monto > 99_999_999_999) {
    fail(400, 'Ingresa un monto entre $0,01 y $999.999.999,99.');
  }
  if (!validDate(fecha)) fail(400, 'Selecciona una fecha válida.');
  if (!validId(categoria) || !await Category.exists({ _id: categoria, tipo })) {
    fail(400, 'Selecciona una categoría que corresponda al tipo de movimiento.');
  }
  return { descripcion, monto, tipo, categoria, fecha };
}

function monthFilter(month) {
  if (month === undefined || month === '') return {};
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    fail(400, 'Selecciona un mes válido.');
  }
  return { fecha: { $gte: month + '-01', $lte: month + '-31' } };
}

app.get('/api/categorias', async (_req, res) => {
  res.json(await Category.find().select('-clave').sort({ nombre: 1 }).collation({ locale: 'es' }).lean());
});

app.post('/api/categorias', async (req, res) => {
  const { _id, nombre, tipo } = await Category.create(readCategory(req.body, true));
  res.status(201).json({ _id, nombre, tipo });
});

app.patch('/api/categorias/:id', async (req, res) => {
  const category = await Category.findByIdAndUpdate(requireId(req.params.id), readCategory(req.body, false), {
    returnDocument: 'after', runValidators: true,
  }).select('-clave').lean();
  if (!category) fail(404, 'La categoría no existe.');
  res.json(category);
});

app.delete('/api/categorias/:id', async (req, res) => {
  const id = requireId(req.params.id);
  await writeWithCategory(async () => {
    if (await Movement.exists({ categoria: id })) {
      fail(409, 'Esta categoría tiene movimientos. Reasígnalos antes de eliminarla.');
    }
    if (!await Category.findByIdAndDelete(id)) fail(404, 'La categoría no existe.');
  });
  res.status(204).end();
});

app.get('/api/movimientos', async (req, res) => {
  const filter = monthFilter(req.query.mes);
  if (req.query.tipo) {
    if (!types.includes(req.query.tipo)) fail(400, 'El tipo de movimiento no es válido.');
    filter.tipo = req.query.tipo;
  }
  if (req.query.categoria) filter.categoria = requireId(req.query.categoria);
  const limit = req.query.limite === undefined ? 20 : Number(req.query.limite);
  const page = req.query.pagina === undefined ? 1 : Number(req.query.pagina);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(page) || page < 1 || page > 1_000_000) {
    fail(400, 'La página solicitada no es válida.');
  }
  const [movimientos, total] = await Promise.all([
    Movement.find(filter).sort({ fecha: -1, _id: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('categoria', 'nombre').lean(),
    Movement.countDocuments(filter),
  ]);
  res.json({ movimientos, total });
});

app.post('/api/movimientos', async (req, res) => {
  const movement = await writeWithCategory(async () => Movement.create(await readMovement(req.body)));
  res.status(201).json(movement);
});

app.put('/api/movimientos/:id', async (req, res) => {
  const id = requireId(req.params.id);
  const movement = await writeWithCategory(async () => Movement.findByIdAndUpdate(id, await readMovement(req.body), {
    returnDocument: 'after', runValidators: true,
  }));
  if (!movement) fail(404, 'El movimiento no existe.');
  res.json(movement);
});

app.delete('/api/movimientos/:id', async (req, res) => {
  const movement = await Movement.findByIdAndDelete(requireId(req.params.id));
  if (!movement) fail(404, 'El movimiento no existe.');
  res.status(204).end();
});

function totals(rows) {
  const ingresos = rows.find(row => row._id === 'ingreso')?.monto ?? 0;
  const gastos = rows.find(row => row._id === 'gasto')?.monto ?? 0;
  return { ingresos, gastos, saldo: ingresos - gastos };
}

app.get('/api/resumen', async (req, res) => {
  const filter = monthFilter(req.query.mes);
  const sumByType = { $group: { _id: '$tipo', monto: { $sum: '$monto' } } };
  const [result] = await Movement.aggregate([{ $facet: {
    historico: [sumByType],
    periodo: [{ $match: filter }, sumByType],
    categorias: [
      { $match: filter },
      { $group: { _id: { categoria: '$categoria', tipo: '$tipo' }, monto: { $sum: '$monto' } } },
      { $lookup: { from: 'categorias', localField: '_id.categoria', foreignField: '_id', as: 'categoria' } },
      { $project: { _id: 0, tipo: '$_id.tipo', monto: 1, nombre: { $ifNull: [{ $first: '$categoria.nombre' }, 'Sin categoría'] } } },
      { $sort: { monto: -1, nombre: 1 } },
    ],
    dias: [
      { $match: filter },
      { $group: { _id: { fecha: '$fecha', tipo: '$tipo' }, monto: { $sum: '$monto' } } },
      { $project: { _id: 0, fecha: '$_id.fecha', tipo: '$_id.tipo', monto: 1 } },
    ],
  } }]);
  res.json({
    historico: totals(result.historico),
    periodo: totals(result.periodo),
    categorias: result.categorias,
    dias: result.dias,
  });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
app.use(express.static(fileURLToPath(new URL('./public/', import.meta.url))));
app.use((error, _req, res, _next) => {
  if (error.code === 11000) return res.status(409).json({ error: 'Ya existe una categoría con ese nombre y tipo.' });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'El cuerpo de la petición no es válido.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'La petición es demasiado grande.' });
  if (error.status) return res.status(error.status).json({ error: error.message });
  if (error.name === 'ValidationError') return res.status(400).json({ error: 'Revisa los datos ingresados.' });
  console.error(error);
  res.status(500).json({ error: 'Ocurrió un error al guardar o consultar los datos.' });
});

const defaults = {
  ingreso: ['Salario', 'Trabajo independiente', 'Otros ingresos'],
  gasto: ['Alimentación', 'Transporte', 'Vivienda', 'Servicios', 'Salud', 'Entretenimiento', 'Otros gastos'],
};

async function migrateFields() {
  await Movement.collection.updateMany(
    { montoCentavos: { $exists: true }, monto: { $exists: false } },
    { $rename: { montoCentavos: 'monto' } },
  );
  await Movement.collection.updateMany(
    { montoCentavos: { $exists: true }, monto: { $exists: true } },
    { $unset: { montoCentavos: '' } },
  );
  // MongoDB keeps _id first. Rewrite only documents with a different field order.
  const firstFields = { $slice: [
    { $map: { input: { $objectToArray: '$$ROOT' }, in: '$$this.k' } }, 4,
  ] };
  await Category.collection.updateMany(
    { $expr: { $ne: [firstFields, ['_id', 'nombre', 'clave', 'tipo']] } },
    [{ $replaceWith: { $mergeObjects: [{ _id: '$_id', nombre: '$nombre', clave: '$clave', tipo: '$tipo' }, '$$ROOT'] } }],
  );
}

async function start() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/pal_gasto';
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([Category.init(), Movement.init()]);
  const settings = mongoose.connection.collection('configuracion');
  if (!await settings.findOne({ _id: 'categorias-iniciales' })) {
    const operations = Object.entries(defaults).flatMap(([tipo, names]) => names.map(nombre => {
      const category = readCategory({ nombre, tipo }, true);
      return { updateOne: {
        filter: { tipo, clave: category.clave },
        update: { $setOnInsert: category },
        upsert: true,
      } };
    }));
    await Category.bulkWrite(operations);
    await settings.updateOne({ _id: 'categorias-iniciales' }, { $setOnInsert: { creadaEn: new Date() } }, { upsert: true });
  }
  await migrateFields();
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`Pa'l Gasto disponible en http://127.0.0.1:${server.address().port}`);
  });
  server.on('error', async error => {
    console.error('No se pudo iniciar el servidor:', error.message);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

start().catch(async error => {
  console.error('No se pudo iniciar Pa\'l Gasto:', error.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
