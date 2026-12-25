import {families, generate, preset} from '../release/engine.mjs';
import {audit, plan} from '../release/delivery.mjs';
import {checkRules, predicates, ruleOrder} from '../release/rules.mjs';

const layouts = ['warehouse', 'assembly', 'inspection', 'sorting', 'blank'];
const measurements = Object.keys(families);
const maxCount = 100;
const seedLimit = 128;
const defaults = {preset:'warehouse', seed:'42', count:1, variation:true};

function conditionSchema(binary) {
  const properties = {
    family:{type:'string', enum:measurements.filter(name => predicates[name][2] === binary),
      description:binary ? 'Check reachability, line of sight or pallet fit.' : 'Measure distance, clearance, pallet slots or obstacle groups.'},
    op:{type:'string', enum:binary ? ['yes', 'no'] : ['<=', '>=', '='],
      description:binary ? 'Required answer.' : 'Compare the measurement with the threshold.'}
  };
  if (!binary) properties.value = {type:'number', minimum:0, maximum:1e6,
    description:'Threshold in meters for distance, cells for sizing, or a count for capacity and groups.'};
  return {type:'object', additionalProperties:false, properties, required:Object.keys(properties)};
}

export const floorSchema = {
  type:'object', additionalProperties:false,
  description:'Generate verified floor-plan questions. Choose one family or supply rules for a combined yes or no decision.',
  properties:{
    preset:{type:'string', enum:layouts, default:defaults.preset, description:'Starting floor plan. The first example uses this layout.'},
    family:{type:'string', enum:[...measurements, 'custom'],
      description:'Defaults to route for a single question or custom when rules are supplied. Only custom accepts rules.'},
    count:{type:'integer', minimum:1, maximum:maxCount, default:defaults.count, description:'Number of plans, with one question per plan.'},
    seed:{anyOf:[{type:'string', pattern:'\\S', maxLength:seedLimit},
      {type:'integer', minimum:Number.MIN_SAFE_INTEGER, maximum:Number.MAX_SAFE_INTEGER}],
      default:defaults.seed, description:'Reproducible seed for layout variations.'},
    variation:{type:'boolean', default:defaults.variation, description:'Vary positions, dimensions and obstacles. False changes only obstacles.'},
    rules:{type:'array', minItems:1, maxItems:12, uniqueItems:true,
      items:{oneOf:[conditionSchema(true), conditionSchema(false)]},
      description:'Conditions for a custom question. An impossible route fails every distance comparison.'},
    minimum:{type:'integer', minimum:1, maximum:12, description:'How many rules must pass. Defaults to all supplied rules.'}
  },
  dependencies:{minimum:['rules'], rules:{properties:{family:{const:'custom'}}}},
  if:{required:['family'], properties:{family:{const:'custom'}}},
  then:{required:['rules'], properties:{rules:{}}}
};

function checkKeys(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected a floor specification or rule object.');
  for (const key of Object.keys(value)) if (!Object.hasOwn(allowed, key)) throw Error('Unexpected field: ' + key);
}

function normalize(input) {
  checkKeys(input, floorSchema.properties);
  const spec = {...defaults, family:input.rules === undefined ? 'route' : 'custom', ...input};
  const {family, seed, count, variation, rules} = spec;
  if (!layouts.includes(spec.preset)) throw Error('Unknown floor preset.');
  if (!Number.isInteger(count) || count < 1 || count > maxCount) throw Error('Choose 1 to 100 floor plans.');
  if (typeof seed === 'string' ? !seed.trim() || seed.length > seedLimit : !Number.isSafeInteger(seed)) {
    throw Error('Supply a nonblank seed of up to 128 characters or a safe integer.');
  }
  if (typeof variation !== 'boolean') throw Error('Variation must be a boolean.');
  if (family === 'custom') {
    if (!Array.isArray(rules) || rules.length < 1 || rules.length > 12) throw Error('Supply 1 to 12 custom rules.');
    for (const rule of rules) {
      checkKeys(rule, {family:true, op:true, value:true});
      if (!measurements.includes(rule.family)) throw Error('Unknown rule measurement.');
      if (predicates[rule.family][2] && 'value' in rule) throw Error('A yes or no rule takes no numeric value.');
    }
    spec.rules = structuredClone(rules);
    if (input.minimum === undefined) spec.minimum = rules.length;
  } else {
    if (!measurements.includes(family)) throw Error('Unknown floor question family.');
    if ('rules' in input || 'minimum' in input) throw Error('Only custom questions accept rules or a minimum.');
  }
  return spec;
}

export function makeFloor(input = {}) {
  const spec = normalize(input);
  const {family, count, seed, variation, rules, minimum} = spec;
  const world = preset(spec.preset);
  const custom = family === 'custom';
  const batch = custom ? ruleOrder({world, rules, minimum, seed, count, variation})
    : generate(world, {mode:variation ? 'variation' : 'standard', family, seed, count});
  if (custom) checkRules(batch);
  else audit(batch);
  if (batch.rows.length !== count) throw Error('Could not verify the requested number of unique plans.');
  const rows = batch.rows.map(row => {
    const task = custom ? row : row.tasks.find(t => t.family === family);
    const {width, height, cell, robot, pallet} = row.world;
    return {
      id:'v' + task.id, svg:plan(row.world), question:task.question, answer:task.answer,
      meta:{family, verified:true, worldId:custom ? row.worldId : row.id,
        width, height, cell_m:cell, robot_cells:robot, pallet_cells:pallet}
    };
  });
  return {spec, rows};
}
