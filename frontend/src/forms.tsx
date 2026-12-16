// Every form that adds or changes a record. Nothing is filled in with an invented farm detail:
// required answers start empty, and common animals and crops are only buttons to tap.
import { useState, type FormEvent } from 'react';
import { Layers, Save, Tag } from 'lucide-react';
import type { Animal, Batch, CropType, Death, Farm, Field as CropField, Litter, Parent, Person, Planting, Species, User } from './api';
import { AnimalArt, CropArt } from './Art';
import { day, Field, Stepper, today } from './ui';

export type FormKind = 'farm' | 'farmEdit' | 'species' | 'cropType' | 'animal' | 'birth' | 'death' | 'field' | 'planting' | 'harvest' | 'job' | 'person' | 'business';
export type FormAsk = { kind: FormKind; speciesId?: string; farm?: Farm; planting?: Planting };
export const formTitle: Record<FormKind, string> = { farm: 'Add a farm', farmEdit: 'Farm details', species: 'Add an animal type', cropType: 'Add a crop', animal: 'Add animal record', birth: 'Record Birth', death: 'Record Death', field: 'Add a field', planting: 'Add planting', harvest: 'Record harvest', job: 'Add a job', person: 'Add a person', business: 'New farm business' };
export const parentLabel = (a?: Parent | null) => (a ? [a.tag, a.name].filter(Boolean).join(' · ') || 'No tag' : null);

const NO_FARM = 'none';
type Props = { ask: FormAsk; farmId: string; me: User; farms: Farm[]; species: Species[]; cropTypes: CropType[]; animals: Animal[]; batches: Batch[]; fields: CropField[]; litters: Litter[]; deaths: Death[]; people: Person[]; save: (path: string, body: Record<string, unknown>, method?: 'POST' | 'PATCH') => Promise<void>; busy: boolean };

// Quick picks only. Nothing is added until the person chooses one and saves it.
const commonAnimals = [['Pigs', 'Pig', 'Piglet', 'INDIVIDUAL'], ['Chickens', 'Chicken', 'Chick', 'BATCH'], ['Goats', 'Goat', 'Kid', 'INDIVIDUAL'], ['Cattle', 'Cow', 'Calf', 'INDIVIDUAL'], ['Sheep', 'Sheep', 'Lamb', 'INDIVIDUAL']];
const commonCrops = ['Maize', 'Soybeans', 'Cassava'];

export function RecordForm({ ask, farmId, me, farms, species, cropTypes, animals, batches, fields, litters, deaths, people, save, busy }: Props) {
  const { kind } = ask;
  const [speciesId, setSpeciesId] = useState(ask.speciesId || (species.length === 1 ? species[0].id : ''));
  const [farm, setFarm] = useState(farmId !== 'all' ? farmId : farms.length === 1 ? farms[0].id : !farms.length && me.role !== 'MANAGER' && me.role !== 'FARM_HAND' ? NO_FARM : '');
  const boss = me.role === 'OWNER' || me.role === 'SYSTEM_ADMIN', farmValue = farm === NO_FARM ? undefined : farm;
  const [who, setWho] = useState<'animal' | 'litter' | 'batch'>(species.find((s) => s.id === ask.speciesId)?.trackingMode === 'BATCH' ? 'batch' : 'animal');
  const [pick, setPick] = useState({ name: '', singularName: '', youngName: '', trackingMode: 'INDIVIDUAL' });
  const [crop, setCrop] = useState('');
  const chosen = species.find((s) => s.id === speciesId), inBatches = chosen?.trackingMode === 'BATCH';
  const ofType = (sex: string) => animals.filter((a) => a.sex !== sex && a.species?.id === speciesId && a.status !== 'DEAD');
  const inScope = (x: { speciesId?: string }) => !ask.speciesId || x.speciesId === ask.speciesId;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const v = (k: string) => String(d.get(k) ?? '').trim() || undefined;
    const n = (k: string) => (v(k) === undefined ? undefined : Number(v(k)));
    const on = (k: string) => d.get(k) === 'on';
    switch (kind) {
      case 'farm': return save('/farms', { name: v('name'), location: v('location'), notes: v('notes') });
      case 'farmEdit': return save(`/farms/${ask.farm!.id}`, { name: v('name'), location: v('location') ?? null, notes: v('notes') ?? null }, 'PATCH');
      case 'species': return save('/species', { name: pick.name.trim(), singularName: pick.singularName.trim() || pick.name.trim(), youngName: pick.youngName.trim() || null, trackingMode: pick.trackingMode });
      case 'cropType': return save('/crops/types', { name: crop.trim() });
      case 'animal': return inBatches
        ? save('/batches', { farmId: farmValue, speciesId, name: v('batchName'), startCount: n('startCount'), arrivedOn: v('arrivedOn'), notes: v('notes') })
        : save('/animals', { farmId: farmValue, speciesId, tag: v('tag'), name: v('name'), sex: v('sex'), breed: v('breed'), birthDate: v('birthDate'), motherId: v('motherId'), fatherId: v('fatherId'), notes: v('notes') });
      case 'birth': {
        const tags = String(d.get('offspringTags') || '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
        return save('/litters', { farmId: farmValue, speciesId, motherId: v('motherId'), fatherId: v('fatherId'), bornOn: v('bornOn'), bornAlive: n('bornAlive'), stillborn: n('stillborn') ?? 0, notes: v('notes'), ...(tags.length ? { offspring: tags.map((tag) => ({ tag })) } : {}) });
      }
      case 'death': return save('/deaths', { ...(who === 'animal' ? { animalId: v('animalId') } : { [`${who}Id`]: v(`${who}Id`), count: n('count') }), diedOn: v('diedOn'), cause: v('cause'), notes: v('notes') });
      case 'field': return save('/crops/fields', { farmId: farmValue, name: v('name'), sizeHectares: n('sizeHectares'), soil: v('soil') });
      case 'planting': return save('/crops/plantings', { fieldId: v('fieldId'), cropTypeId: v('cropTypeId'), plantedOn: v('plantedOn'), expectedHarvest: v('expectedHarvest'), notes: v('notes') });
      case 'harvest': return save(`/crops/plantings/${ask.planting!.id}`, { harvestedOn: v('harvestedOn'), harvestQuantity: n('harvestQuantity'), harvestUnit: v('harvestUnit') }, 'PATCH');
      case 'job': { const due = v('dueAt'), repeat = on('repeat'); return save('/tasks', { farmId: farmValue, title: v('title'), description: v('description'), location: v('location'), priority: v('priority'), assigneeId: v('assigneeId'), dueAt: due ? new Date(due).toISOString() : undefined, needsApproval: on('needsApproval'), ...(repeat ? { repeat: 'DAILY' } : {}) }); }
      case 'person': return save('/users', { name: v('name'), username: v('username'), password: v('password'), role: v('role'), farmIds: d.getAll('farmIds'), phone: v('phone'), canRecordBirths: on('canRecordBirths'), canRecordDeaths: on('canRecordDeaths'), canEditAnimals: on('canEditAnimals'), canManageTasks: on('canManageTasks') });
      case 'business': return save('/admin/organizations', { name: v('business'), owner: { name: v('name'), username: v('username'), phone: v('phone') } });
    }
  }

  const farmPick = <Field label="Farm" need><select name="farmId" required value={farm} onChange={(e) => setFarm(e.target.value)}><option value="">Choose a farm</option>{farms.map((f) => <option value={f.id} key={f.id}>{f.name}</option>)}{boss && <option value={NO_FARM}>No farm yet</option>}</select>{farm === NO_FARM && <small className="flag"><i className="dot warn" /> You can choose the farm later. Until then it is marked orange.</small>}</Field>;
  const typePick = <Field label="Animal type" need><select name="speciesId" required value={speciesId} onChange={(e) => setSpeciesId(e.target.value)}><option value="">Choose a type</option>{species.map((s) => <option value={s.id} key={s.id}>{s.name}</option>)}</select></Field>;
  const parents = <div className="form-grid">{([['motherId', 'Mother', 'MALE'], ['fatherId', 'Father', 'FEMALE']] as const).map(([name, label, not]) => <Field label={label} key={name}><select name={name}><option value="">Not recorded</option>{ofType(not).map((a) => <option value={a.id} key={a.id}>{parentLabel(a)}</option>)}</select></Field>)}</div>;
  const notes = <Field label="Notes"><textarea name="notes" /></Field>;
  const login = <><Field label="Username" need><input name="username" required minLength={3} autoComplete="off" autoCapitalize="none" /></Field>{kind === 'person' && <Field label="First password (8 characters or more)" need><input name="password" required minLength={8} type="password" autoComplete="new-password" /></Field>}<Field label="Phone number"><input name="phone" type="tel" autoComplete="off" /></Field></>;

  return <form className="record-form" onSubmit={submit}>
    {(kind === 'farm' || kind === 'farmEdit') && <>
      <Field label="Farm name" need><input name="name" required defaultValue={ask.farm?.name} autoComplete="off" /></Field>
      <Field label="Where is it?"><input name="location" defaultValue={ask.farm?.location ?? ''} placeholder="Town or region" autoComplete="off" /></Field>
      <Field label="Notes"><textarea name="notes" defaultValue={ask.farm?.notes ?? ''} /></Field>
    </>}
    {kind === 'species' && <>
      <div className="picks" role="group" aria-label="Common animals">{commonAnimals.filter(([name]) => !species.some((s) => s.name.toLowerCase() === name.toLowerCase())).map(([name, singularName, youngName, trackingMode]) => <button type="button" key={name} className={pick.name === name ? 'on' : ''} onClick={() => setPick({ name, singularName, youngName, trackingMode })}><AnimalArt name={name} /><b>{name}</b></button>)}</div>
      <p className="hint">Tap one, or type any other animal below.</p>
      <Field label="Name" need><input name="name" required value={pick.name} onChange={(e) => setPick({ ...pick, name: e.target.value })} autoComplete="off" /></Field>
      <div className="form-grid"><Field label="One of them is called"><input name="singularName" value={pick.singularName} onChange={(e) => setPick({ ...pick, singularName: e.target.value })} autoComplete="off" /></Field><Field label="Their young are called"><input name="youngName" value={pick.youngName} onChange={(e) => setPick({ ...pick, youngName: e.target.value })} autoComplete="off" /></Field></div>
      <Field label="How do you keep track of them?" need><select name="trackingMode" value={pick.trackingMode} onChange={(e) => setPick({ ...pick, trackingMode: e.target.value })}><option value="INDIVIDUAL">Each one has a tag</option><option value="BATCH">Counted in groups (best for birds)</option></select></Field>
    </>}
    {kind === 'cropType' && <>
      <div className="picks" role="group" aria-label="Common crops">{commonCrops.filter((c) => !cropTypes.some((t) => t.name.toLowerCase() === c.toLowerCase())).map((c) => <button type="button" key={c} className={crop === c ? 'on' : ''} onClick={() => setCrop(c)}><CropArt name={c} /><b>{c}</b></button>)}</div>
      <p className="hint">Tap one, or type any other crop below.</p>
      <Field label="Crop name" need><input name="name" required value={crop} onChange={(e) => setCrop(e.target.value)} autoComplete="off" /></Field>
    </>}
    {kind === 'animal' && <>{farmPick}{typePick}{inBatches
      ? <><Field label="Group name" need><input name="batchName" required autoComplete="off" /></Field><Stepper name="startCount" label="How many arrived" min={1} need /><Field label="Date they arrived" need><input name="arrivedOn" type="date" required /></Field>{notes}</>
      : <><Field label="Tag number or ID" need><input name="tag" required autoComplete="off" /></Field><Field label="Name"><input name="name" autoComplete="off" /></Field><div className="form-grid"><Field label="Sex"><select name="sex"><option value="">Not recorded</option><option value="FEMALE">Female</option><option value="MALE">Male</option></select></Field><Field label="Breed"><input name="breed" autoComplete="off" /></Field></div><Field label="Date of birth"><input name="birthDate" type="date" /></Field>{parents}{notes}</>}</>}
    {kind === 'birth' && <>{farmPick}{typePick}{parents}<Field label="Birth date" need><input name="bornOn" type="date" required max={today()} defaultValue={today()} /></Field><Stepper name="bornAlive" label="Born alive" need /><Stepper name="stillborn" label="Stillborn" start="0" />
      <details><summary>Add tags or notes</summary><Field label="Tags for the newborns, one on each line"><textarea name="offspringTags" /></Field>{notes}</details></>}
    {kind === 'death' && <>
      <div className="choices" role="group" aria-label="What died?">{([['animal', 'Tagged animal'], ['litter', 'Untagged young'], ['batch', 'From a group']] as const).map(([k, label]) => <button type="button" key={k} aria-pressed={who === k} className={who === k ? 'on' : ''} onClick={() => setWho(k)}>{k === 'animal' ? <Tag size={26} fill="currentColor" stroke="none" /> : k === 'litter' ? <span className="choice-art"><AnimalArt name={species.find((s) => s.id === ask.speciesId)?.name} /></span> : <Layers size={26} />}{label}</button>)}</div>
      {who === 'animal' && <Field label="Animal (tag)" need><select name="animalId" required><option value="">Choose an animal</option>{animals.filter((a) => (a.status ?? 'ALIVE') === 'ALIVE' && (!ask.speciesId || a.species?.id === ask.speciesId)).map((a) => <option value={a.id} key={a.id}>{parentLabel(a)}{a.species ? ` (${a.species.name})` : ''}</option>)}</select></Field>}
      {who === 'litter' && <Field label="Which birth?" need><select name="litterId" required><option value="">Choose a birth</option>{litters.filter((l) => !ask.speciesId || l.species?.id === ask.speciesId).map((l) => <option value={l.id} key={l.id}>{day(l.bornOn)}: {parentLabel(l.mother) ?? 'mother not recorded'}, {l.stillAlive ?? l.bornAlive} alive</option>)}</select></Field>}
      {who === 'batch' && <Field label="Which group?" need><select name="batchId" required><option value="">Choose a group</option>{batches.filter(inScope).map((b) => <option value={b.id} key={b.id}>{b.name}, {b.current} alive</option>)}</select></Field>}
      {who !== 'animal' && <Stepper name="count" label="How many died" min={1} need />}
      <Field label="Date of death" need><input name="diedOn" type="date" required max={today()} defaultValue={today()} /></Field>
      <Field label="Cause (if known)"><input name="cause" list="causes" maxLength={200} autoComplete="off" /></Field><datalist id="causes">{[...new Set(deaths.map((x) => x.cause).filter(Boolean))].map((c) => <option value={c!} key={c} />)}</datalist>{notes}
    </>}
    {kind === 'field' && <>{farmPick}<Field label="Field name" need><input name="name" required autoComplete="off" /></Field><div className="form-grid"><Field label="Size in hectares"><input name="sizeHectares" type="number" min="0.01" step="0.01" inputMode="decimal" /></Field><Field label="Soil"><input name="soil" autoComplete="off" /></Field></div></>}
    {kind === 'planting' && <><Field label="Field" need><select name="fieldId" required defaultValue={fields.length === 1 ? fields[0].id : ''}><option value="">Choose a field</option>{fields.map((f) => <option value={f.id} key={f.id}>{f.name}</option>)}</select></Field><Field label="Crop" need><select name="cropTypeId" required defaultValue={cropTypes.length === 1 ? cropTypes[0].id : ''}><option value="">Choose a crop</option>{cropTypes.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}</select></Field><div className="form-grid"><Field label="Planted on" need><input name="plantedOn" type="date" required /></Field><Field label="Expected harvest"><input name="expectedHarvest" type="date" /></Field></div>{notes}</>}
    {kind === 'harvest' && <><p className="hint">{ask.planting?.cropType?.name} in {ask.planting?.field?.name}</p><Field label="Harvested on" need><input name="harvestedOn" type="date" required max={today()} defaultValue={today()} /></Field><div className="form-grid"><Field label="How much"><input name="harvestQuantity" type="number" min="0" step="any" inputMode="decimal" /></Field><Field label="Measured in"><input name="harvestUnit" placeholder="Bags, kg…" autoComplete="off" /></Field></div></>}
    {kind === 'job' && <>{farmPick}<Field label="What needs doing?" need><input name="title" required autoComplete="off" /></Field><Field label="Details"><textarea name="description" /></Field><Field label="Who should do it?"><select name="assigneeId"><option value="">Nobody yet</option>{people.filter((p) => p.role === 'OWNER' || !p.farmIds || !farmValue || p.farmIds.includes(farm)).map((p) => <option value={p.id} key={p.id}>{p.name}</option>)}</select></Field><div className="form-grid"><Field label="Due"><input name="dueAt" type="datetime-local" /></Field><Field label="How urgent?"><select name="priority" defaultValue="NORMAL"><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></Field></div><label className="check"><input name="needsApproval" type="checkbox" /> I want to approve it when it is done</label><label className="check"><input name="repeat" type="checkbox" onChange={(e) => { const due = e.target.form?.elements.namedItem('dueAt') as HTMLInputElement | null; if (due) due.required = e.target.checked; }} /> Repeat every day at this time</label></>}
    {kind === 'person' && <><Field label="Full name" need><input name="name" required autoComplete="off" /></Field>{login}<Field label="Role" need><select name="role"><option value="FARM_HAND">Farm hand</option>{me.role !== 'MANAGER' && <option value="MANAGER">Farm manager</option>}</select></Field><fieldset><legend>Which farms do they work on?</legend>{!farms.length && <small className="flag"><i className="dot warn" /> No farms yet. You can choose one for them later.</small>}{farms.map((f) => <label className="check" key={f.id}><input type="checkbox" name="farmIds" value={f.id} defaultChecked={farms.length === 1} /> {f.name}</label>)}</fieldset><fieldset><legend>They can also</legend>{([['canRecordBirths', 'Record births'], ['canRecordDeaths', 'Record deaths'], ['canEditAnimals', 'Add and change animals'], ['canManageTasks', 'Give out and approve jobs']] as const).map(([k, label]) => <label className="check" key={k}><input type="checkbox" name={k} /> {label}</label>)}</fieldset></>}
    {kind === 'business' && <><p className="hint">This starts empty. The owner adds the farms, animals, crops and people. After you save, you get a one-time code for them to choose their own password.</p><Field label="Business name" need><input name="business" required autoComplete="off" /></Field><Field label="Owner's name" need><input name="name" required autoComplete="off" /></Field>{login}</>}
    <div className="modal-actions"><button type="submit" className="primary big" disabled={busy}><Save size={18} />{busy ? 'Saving…' : kind === 'birth' ? 'Save Birth Record' : kind === 'death' ? 'Save Death Record' : 'Save'}</button></div>
  </form>;
}
