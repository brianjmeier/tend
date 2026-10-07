// @bun
var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};
var __esm = (fn, res, err) => () => {
  if (fn)
    try {
      res = fn(fn = 0);
    } catch (e) {
      err = [e];
    }
  if (err)
    throw err[0];
  return res;
};
var __require = import.meta.require;

// .cache/night-zapier/no-cli-login.ts
var exports_no_cli_login = {};
var init_no_cli_login = __esm(() => {
  throw new Error("Interactive SDK CLI login is unavailable in Day; use its configured client credentials.");
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk/dist/chunk-Y6FXYEAI.mjs
var __require2 = /* @__PURE__ */ ((x) => __require)(function(x) {
  if (true)
    return __require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/core.js
var NEVER = Object.freeze({
  status: "aborted"
});
function $constructor(name, initializer, params) {
  function init(inst, def) {
    if (!inst._zod) {
      Object.defineProperty(inst, "_zod", {
        value: {
          def,
          constr: _,
          traits: new Set
        },
        enumerable: false
      });
    }
    if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer(inst, def);
    const proto = _.prototype;
    const keys = Object.keys(proto);
    for (let i = 0;i < keys.length; i++) {
      const k = keys[i];
      if (!(k in inst)) {
        inst[k] = proto[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;

  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    var _a;
    const inst = params?.Parent ? new Definition : this;
    init(inst, def);
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    for (const fn of inst._zod.deferred) {
      fn();
    }
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $brand = Symbol("zod_brand");

class $ZodAsyncError extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
}

class $ZodEncodeError extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
}
var globalConfig = {};
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/util.js
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array, separator = "|") {
  return array.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
function cached(getter) {
  const set = false;
  return {
    get value() {
      if (!set) {
        const value = getter();
        Object.defineProperty(this, "value", { value });
        return value;
      }
      throw new Error("cached value already set");
    }
  };
}
function nullish(input) {
  return input === null || input === undefined;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepString = step.toString();
  let stepDecCount = (stepString.split(".")[1] || "").length;
  if (stepDecCount === 0 && /\d?e-\d?/.test(stepString)) {
    const match = stepString.match(/\d?e-(\d?)/);
    if (match?.[1]) {
      stepDecCount = Number.parseInt(match[1]);
    }
  }
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
var EVALUATING = Symbol("evaluating");
function defineLazy(object, key, getter) {
  let value = undefined;
  Object.defineProperty(object, key, {
    get() {
      if (value === EVALUATING) {
        return;
      }
      if (value === undefined) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object, key, {
        value: v
      });
    },
    configurable: true
  });
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = cached(() => {
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === undefined)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  return o;
}
var propertyKeyTypes = new Set(["string", "number", "symbol"]);
var primitiveTypes = new Set(["string", "number", "bigint", "boolean", "symbol", "undefined"]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== undefined) {
    if (params?.error !== undefined)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin === "optional" && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = {
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-340282346638528860000000000000000000000, 340282346638528860000000000000000000000],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = {};
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        newShape[key] = currDef.shape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = { ...schema._zod.def.shape };
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        delete newShape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = schema._zod.def.shape;
    for (const key in shape) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== undefined) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function merge(a, b) {
  const def = mergeDefs(a._zod.def, {
    get shape() {
      const _shape = { ...a._zod.def.shape, ...b._zod.def.shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: []
  });
  return clone(a, def);
}
function partial(Class, schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".partial() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in oldShape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      } else {
        for (const key in oldShape) {
          shape[key] = Class ? new Class({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    },
    checks: []
  });
  return clone(schema, def);
}
function required(Class, schema, mask) {
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in shape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      } else {
        for (const key in oldShape) {
          shape[key] = new Class({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    }
  });
  return clone(schema, def);
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a;
    (_a = iss).path ?? (_a.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function finalizeIssue(iss, ctx, config) {
  const full = { ...iss, path: iss.path ?? [] };
  if (!iss.message) {
    const message = unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config.customError?.(iss)) ?? unwrapMessage(config.localeError?.(iss)) ?? "Invalid input";
    full.message = message;
  }
  delete full.inst;
  delete full.continue;
  if (!ctx?.reportInput) {
    delete full.input;
  }
  return full;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/errors.js
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  Object.defineProperty(inst, "_zod", {
    value: inst._zod,
    enumerable: false
  });
  Object.defineProperty(inst, "issues", {
    value: def,
    enumerable: false
  });
  inst.message = JSON.stringify(def, jsonStringifyReplacer, 2);
  Object.defineProperty(inst, "toString", {
    value: () => inst.message,
    enumerable: false
  });
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, { Parent: Error });
function flattenError(error, mapper = (issue) => issue.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error.issues) {
    if (sub.path.length > 0) {
      fieldErrors[sub.path[0]] = fieldErrors[sub.path[0]] || [];
      fieldErrors[sub.path[0]].push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error, mapper = (issue) => issue.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error) => {
    for (const issue of error.issues) {
      if (issue.code === "invalid_union" && issue.errors.length) {
        issue.errors.map((issues) => processError({ issues }));
      } else if (issue.code === "invalid_key") {
        processError({ issues: issue.issues });
      } else if (issue.code === "invalid_element") {
        processError({ issues: issue.issues });
      } else if (issue.path.length === 0) {
        fieldErrors._errors.push(mapper(issue));
      } else {
        let curr = fieldErrors;
        let i = 0;
        while (i < issue.path.length) {
          const el = issue.path[i];
          const terminal = i === issue.path.length - 1;
          if (!terminal) {
            curr[el] = curr[el] || { _errors: [] };
          } else {
            curr[el] = curr[el] || { _errors: [] };
            curr[el]._errors.push(mapper(issue));
          }
          curr = curr[el];
          i++;
        }
      }
    }
  };
  processError(error);
  return fieldErrors;
}

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/parse.js
var _parse = (_Err) => (schema, value, _ctx, _params) => {
  const ctx = _ctx ? Object.assign(_ctx, { async: false }) : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  if (result.issues.length) {
    const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, _params?.callee);
    throw e;
  }
  return result.value;
};
var parse = /* @__PURE__ */ _parse($ZodRealError);
var _parseAsync = (_Err) => async (schema, value, _ctx, params) => {
  const ctx = _ctx ? Object.assign(_ctx, { async: true }) : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  if (result.issues.length) {
    const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, params?.callee);
    throw e;
  }
  return result.value;
};
var parseAsync = /* @__PURE__ */ _parseAsync($ZodRealError);
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  return result.issues.length ? {
    success: false,
    error: new (_Err ?? $ZodError)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? Object.assign(_ctx, { async: true }) : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? {
    success: false,
    error: new _Err(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);
var _encode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? Object.assign(_ctx, { direction: "backward" }) : { direction: "backward" };
  return _parse(_Err)(schema, value, ctx);
};
var _decode = (_Err) => (schema, value, _ctx) => {
  return _parse(_Err)(schema, value, _ctx);
};
var _encodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? Object.assign(_ctx, { direction: "backward" }) : { direction: "backward" };
  return _parseAsync(_Err)(schema, value, ctx);
};
var _decodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _parseAsync(_Err)(schema, value, _ctx);
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? Object.assign(_ctx, { direction: "backward" }) : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? Object.assign(_ctx, { direction: "backward" }) : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][^\s-]{8,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version) => {
  if (!version)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::|([0-9a-fA-F]{1,4})?::([0-9a-fA-F]{1,4}:?){0,6})\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^[A-Za-z0-9_-]*$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
var date = /* @__PURE__ */ new RegExp(`^${dateSource}$`);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const time = timeSource({ precision: args.precision });
  const opts = ["Z"];
  if (args.local)
    opts.push("");
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const timeRegex = `${time}(?:${opts.join("|")})`;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var string = (params) => {
  const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
  return new RegExp(`^${regex}$`);
};
var bigint = /^-?\d+n?$/;
var integer = /^-?\d+$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var _null = /^null$/i;
var _undefined = /^undefined$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a = inst._zod).onattach ?? (_a.onattach = []);
});
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    const curr = (def.inclusive ? bag.maximum : bag.exclusiveMaximum) ?? Number.POSITIVE_INFINITY;
    if (def.value < curr) {
      if (def.inclusive)
        bag.maximum = def.value;
      else
        bag.exclusiveMaximum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    const curr = (def.inclusive ? bag.minimum : bag.exclusiveMinimum) ?? Number.NEGATIVE_INFINITY;
    if (def.value > curr) {
      if (def.inclusive)
        bag.minimum = def.value;
      else
        bag.exclusiveMinimum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst) => {
    var _a;
    (_a = inst._zod.bag).multipleOf ?? (_a.multipleOf = def.value);
  });
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.format = def.format;
    bag.minimum = minimum;
    bag.maximum = maximum;
    if (isInt)
      bag.pattern = integer;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const curr = inst._zod.bag.maximum ?? Number.POSITIVE_INFINITY;
    if (def.maximum < curr)
      inst._zod.bag.maximum = def.maximum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const curr = inst._zod.bag.minimum ?? Number.NEGATIVE_INFINITY;
    if (def.minimum > curr)
      inst._zod.bag.minimum = def.minimum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== undefined;
  });
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.minimum = def.length;
    bag.maximum = def.length;
    bag.length = def.length;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a, _b;
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.format = def.format;
    if (def.pattern) {
      bag.patterns ?? (bag.patterns = new Set);
      bag.patterns.add(def.pattern);
    }
  });
  if (def.pattern)
    (_a = inst._zod).check ?? (_a.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {});
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position}}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst) => {
    const bag = inst._zod.bag;
    bag.patterns ?? (bag.patterns = new Set);
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/doc.js
class Doc {
  constructor(args = []) {
    this.content = [];
    this.indent = 0;
    if (this)
      this.args = args;
  }
  indented(fn) {
    this.indent += 1;
    fn(this);
    this.indent -= 1;
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split(`
`).filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const args = this?.args;
    const content = this?.content ?? [``];
    const lines = [...content.map((x) => `  ${x}`)];
    return new F(...args, lines.join(`
`));
  }
}

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 3,
  patch: 6
};

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const checks = [...inst._zod.def.checks ?? []];
  if (inst._zod.traits.has("$ZodCheck")) {
    checks.unshift(inst);
  }
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks, ctx) => {
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks) {
        if (ch._zod.def.when) {
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError;
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return checkResult.then((checkResult) => inst._zod.parse(checkResult, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary) => {
            return handleCanaryResult(canary, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return result.then((result) => runChecks(result, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
  defineLazy(inst, "~standard", () => ({
    validate: (value) => {
      try {
        const r = safeParse(inst, value);
        return r.success ? { value: r.data } : { issues: r.error?.issues };
      } catch (_) {
        return safeParseAsync(inst, value).then((r) => r.success ? { value: r.data } : { issues: r.error?.issues });
      }
    },
    vendor: "zod",
    version: 1
  }));
});
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = [...inst?._zod.bag?.patterns ?? []].pop() ?? string(inst._zod.bag);
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_) {}
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === undefined)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url = new URL(trimmed);
      if (def.hostname) {
        def.hostname.lastIndex = 0;
        if (!def.hostname.test(url.hostname)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid hostname",
            pattern: def.hostname.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.protocol) {
        def.protocol.lastIndex = 0;
        if (!def.protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid protocol",
            pattern: def.protocol.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.normalize) {
        payload.value = url.href;
      } else {
        payload.value = trimmed;
      }
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  def.pattern ?? (def.pattern = nanoid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv4`;
});
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv6`;
  inst._zod.check = (payload) => {
    try {
      new URL(`http://[${payload.value}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    const parts = payload.value.split("/");
    try {
      if (parts.length !== 2)
        throw new Error;
      const [address, prefix] = parts;
      if (!prefix)
        throw new Error;
      const prefixNum = Number(prefix);
      if (`${prefixNum}` !== prefix)
        throw new Error;
      if (prefixNum < 0 || prefixNum > 128)
        throw new Error;
      new URL(`http://[${address}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64";
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
function isValidBase64URL(data) {
  if (!base64url.test(data))
    return false;
  const base64 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64url);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64url";
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = inst._zod.bag.pattern ?? number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? "Infinity" : undefined : undefined;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodBigInt = /* @__PURE__ */ $constructor("$ZodBigInt", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = bigint;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = BigInt(payload.value);
      } catch (_) {}
    if (typeof payload.value === "bigint")
      return payload;
    payload.issues.push({
      expected: "bigint",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodUndefined = /* @__PURE__ */ $constructor("$ZodUndefined", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _undefined;
  inst._zod.values = new Set([undefined]);
  inst._zod.optin = "optional";
  inst._zod.optout = "optional";
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (typeof input === "undefined")
      return payload;
    payload.issues.push({
      expected: "undefined",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _null;
  inst._zod.values = new Set([null]);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (input === null)
      return payload;
    payload.issues.push({
      expected: "null",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodAny = /* @__PURE__ */ $constructor("$ZodAny", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodDate = /* @__PURE__ */ $constructor("$ZodDate", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce) {
      try {
        payload.value = new Date(payload.value);
      } catch (_err) {}
    }
    const input = payload.value;
    const isDate = input instanceof Date;
    const isValidDate = isDate && !Number.isNaN(input.getTime());
    if (isValidDate)
      return payload;
    payload.issues.push({
      expected: "date",
      code: "invalid_type",
      input,
      ...isDate ? { received: "Invalid Date" } : {},
      inst
    });
    return payload;
  };
});
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = Array(input.length);
    const proms = [];
    for (let i = 0;i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result) => handleArrayResult(result, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
function handlePropertyResult(result, final, key, input, isOptionalOut) {
  if (result.issues.length) {
    if (isOptionalOut && !(key in input)) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (result.value === undefined) {
    if (key in input) {
      final.value[key] = undefined;
    }
  } else {
    final.value[key] = result.value;
  }
}
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  for (const k of keys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${k}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    keys,
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const isOptionalOut = _catchall.optout === "optional";
  for (const key in input) {
    if (keySet.has(key))
      continue;
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, isOptionalOut)));
    } else {
      handlePropertyResult(r, payload, key, input, isOptionalOut);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  if (!desc?.get) {
    const sh = def.shape;
    Object.defineProperty(def, "shape", {
      get: () => {
        const newSh = { ...sh };
        Object.defineProperty(def, "shape", {
          value: newSh
        });
        return newSh;
      }
    });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazy(inst._zod, "propValues", () => {
    const shape = def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        propValues[key] ?? (propValues[key] = new Set);
        for (const v of field.values)
          propValues[key].add(v);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = {};
    const proms = [];
    const shape = value.shape;
    for (const key of value.keys) {
      const el = shape[key];
      const isOptionalOut = el._zod.optout === "optional";
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, isOptionalOut)));
      } else {
        handlePropertyResult(r, payload, key, input, isOptionalOut);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const generateFastpass = (shape) => {
    const doc = new Doc(["shape", "payload", "ctx"]);
    const normalized = _normalized.value;
    const parseStr = (key) => {
      const k = esc(key);
      return `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    };
    doc.write(`const input = payload.value;`);
    const ids = Object.create(null);
    let counter = 0;
    for (const key of normalized.keys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(`const newResult = {};`);
    for (const key of normalized.keys) {
      const id = ids[key];
      const k = esc(key);
      const schema = shape[key];
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(key)};`);
      if (isOptionalOut) {
        doc.write(`
        if (${id}.issues.length) {
          if (${k} in input) {
            payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
              ...iss,
              path: iss.path ? [${k}, ...iss.path] : [${k}]
            })));
          }
        }

        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {
          payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${k}, ...iss.path] : [${k}]
          })));
        }

        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }

      `);
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    const fn = doc.compile();
    return (payload, ctx) => fn(shape, payload, ctx);
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.options.some((o) => o._zod.optin === "optional") ? "optional" : undefined);
  defineLazy(inst._zod, "optout", () => def.options.some((o) => o._zod.optout === "optional") ? "optional" : undefined);
  defineLazy(inst._zod, "values", () => {
    if (def.options.every((o) => o._zod.values)) {
      return new Set(def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return;
  });
  defineLazy(inst._zod, "pattern", () => {
    if (def.options.every((o) => o._zod.pattern)) {
      const patterns = def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return;
  });
  const single = def.options.length === 1;
  const first = def.options[0]._zod.run;
  inst._zod.parse = (payload, ctx) => {
    if (single) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results) => {
      return handleUnionResults(results, payload, inst, ctx);
    });
  };
});
var $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
  def.inclusive = false;
  $ZodUnion.init(inst, def);
  const _super = inst._zod.parse;
  defineLazy(inst._zod, "propValues", () => {
    const propValues = {};
    for (const option of def.options) {
      const pv = option._zod.propValues;
      if (!pv || Object.keys(pv).length === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(option)}"`);
      for (const [k, v] of Object.entries(pv)) {
        if (!propValues[k])
          propValues[k] = new Set;
        for (const val of v) {
          propValues[k].add(val);
        }
      }
    }
    return propValues;
  });
  const disc = cached(() => {
    const opts = def.options;
    const map = new Map;
    for (const o of opts) {
      const values = o._zod.propValues?.[def.discriminator];
      if (!values || values.size === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(o)}"`);
      for (const v of values) {
        if (map.has(v)) {
          throw new Error(`Duplicate discriminator value "${String(v)}"`);
        }
        map.set(v, o);
      }
    }
    return map;
  });
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isObject(input)) {
      payload.issues.push({
        code: "invalid_type",
        expected: "object",
        input,
        inst
      });
      return payload;
    }
    const opt = disc.value.get(input?.[def.discriminator]);
    if (opt) {
      return opt._zod.run(payload, ctx);
    }
    if (def.unionFallback) {
      return _super(payload, ctx);
    }
    payload.issues.push({
      code: "invalid_union",
      errors: [],
      note: "No matching discriminator",
      discriminator: def.discriminator,
      input,
      path: [def.discriminator],
      inst
    });
    return payload;
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left, right]) => {
        return handleIntersectionResults(payload, left, right);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0;index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = new Map;
  let unrecIssue;
  for (const iss of left.issues) {
    if (iss.code === "unrecognized_keys") {
      unrecIssue ?? (unrecIssue = iss);
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).l = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  for (const iss of right.issues) {
    if (iss.code === "unrecognized_keys") {
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).r = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length && unrecIssue) {
    result.issues.push({ ...unrecIssue, keys: bothKeys });
  }
  if (aborted(result))
    return result;
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    throw new Error(`Unmergable intersection. Error path: ` + `${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodTuple = /* @__PURE__ */ $constructor("$ZodTuple", (inst, def) => {
  $ZodType.init(inst, def);
  const items = def.items;
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        input,
        inst,
        expected: "tuple",
        code: "invalid_type"
      });
      return payload;
    }
    payload.value = [];
    const proms = [];
    const reversedIndex = [...items].reverse().findIndex((item) => item._zod.optin !== "optional");
    const optStart = reversedIndex === -1 ? 0 : items.length - reversedIndex;
    if (!def.rest) {
      const tooBig = input.length > items.length;
      const tooSmall = input.length < optStart - 1;
      if (tooBig || tooSmall) {
        payload.issues.push({
          ...tooBig ? { code: "too_big", maximum: items.length, inclusive: true } : { code: "too_small", minimum: items.length },
          input,
          inst,
          origin: "array"
        });
        return payload;
      }
    }
    let i = -1;
    for (const item of items) {
      i++;
      if (i >= input.length) {
        if (i >= optStart)
          continue;
      }
      const result = item._zod.run({
        value: input[i],
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result) => handleTupleResult(result, payload, i)));
      } else {
        handleTupleResult(result, payload, i);
      }
    }
    if (def.rest) {
      const rest = input.slice(items.length);
      for (const el of rest) {
        i++;
        const result = def.rest._zod.run({
          value: el,
          issues: []
        }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result) => handleTupleResult(result, payload, i)));
        } else {
          handleTupleResult(result, payload, i);
        }
      }
    }
    if (proms.length)
      return Promise.all(proms).then(() => payload);
    return payload;
  };
});
function handleTupleResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values) {
      payload.value = {};
      const recordKeys = new Set;
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result) => {
              if (result.issues.length) {
                payload.issues.push(...prefixIssues(key, result.issues));
              }
              payload.value[key] = result.value;
            }));
          } else {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[key] = result.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          unrecognized = unrecognized ?? [];
          unrecognized.push(key);
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized
        });
      }
    } else {
      payload.value = {};
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result) => {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[keyResult.value] = result.value;
          }));
        } else {
          if (result.issues.length) {
            payload.issues.push(...prefixIssues(key, result.issues));
          }
          payload.value[keyResult.value] = result.value;
        }
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  inst._zod.pattern = new RegExp(`^(${values.filter((k) => propertyKeyTypes.has(typeof k)).map((o) => typeof o === "string" ? escapeRegex(o) : o.toString()).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  if (def.values.length === 0) {
    throw new Error("Cannot create literal schema with no valid values");
  }
  const values = new Set(def.values);
  inst._zod.values = values;
  inst._zod.pattern = new RegExp(`^(${def.values.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output) => {
        payload.value = output;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError;
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(result, input) {
  if (result.issues.length && input === undefined) {
    return { issues: [], value: undefined };
  }
  return result;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  inst._zod.optout = "optional";
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? new Set([...def.innerType._zod.values, undefined]) : undefined;
  });
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (def.innerType._zod.optin === "optional") {
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise)
        return result.then((r) => handleOptionalResult(r, payload.value));
      return handleOptionalResult(result, payload.value);
    }
    if (payload.value === undefined) {
      return payload;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "pattern", () => def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : undefined;
  });
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? new Set([...def.innerType._zod.values, null]) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleDefaultResult(result, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === undefined) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => {
    const v = def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== undefined)) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleNonOptionalResult(result, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === undefined) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => {
        payload.value = result.value;
        if (result.issues.length) {
          payload.value = def.catchValue({
            ...payload,
            error: {
              issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
            },
            input: payload.value
          });
          payload.issues = [];
        }
        return payload;
      });
    }
    payload.value = result.value;
    if (result.issues.length) {
      payload.value = def.catchValue({
        ...payload,
        error: {
          issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
        },
        input: payload.value
      });
      payload.issues = [];
    }
    return payload;
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => def.in._zod.values);
  defineLazy(inst._zod, "optin", () => def.in._zod.optin);
  defineLazy(inst._zod, "optout", () => def.out._zod.optout);
  defineLazy(inst._zod, "propValues", () => def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right) => handlePipeResult(right, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left) => handlePipeResult(left, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.length) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "propValues", () => def.innerType._zod.propValues);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "optin", () => def.innerType?._zod?.optin);
  defineLazy(inst._zod, "optout", () => def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodFunction = /* @__PURE__ */ $constructor("$ZodFunction", (inst, def) => {
  $ZodType.init(inst, def);
  inst._def = def;
  inst._zod.def = def;
  inst.implement = (func) => {
    if (typeof func !== "function") {
      throw new Error("implement() must be called with a function");
    }
    return function(...args) {
      const parsedArgs = inst._def.input ? parse(inst._def.input, args) : args;
      const result = Reflect.apply(func, this, parsedArgs);
      if (inst._def.output) {
        return parse(inst._def.output, result);
      }
      return result;
    };
  };
  inst.implementAsync = (func) => {
    if (typeof func !== "function") {
      throw new Error("implementAsync() must be called with a function");
    }
    return async function(...args) {
      const parsedArgs = inst._def.input ? await parseAsync(inst._def.input, args) : args;
      const result = await Reflect.apply(func, this, parsedArgs);
      if (inst._def.output) {
        return await parseAsync(inst._def.output, result);
      }
      return result;
    };
  };
  inst._zod.parse = (payload, _ctx) => {
    if (typeof payload.value !== "function") {
      payload.issues.push({
        code: "invalid_type",
        expected: "function",
        input: payload.value,
        inst
      });
      return payload;
    }
    const hasPromiseOutput = inst._def.output && inst._def.output._zod.def.type === "promise";
    if (hasPromiseOutput) {
      payload.value = inst.implementAsync(payload.value);
    } else {
      payload.value = inst.implement(payload.value);
    }
    return payload;
  };
  inst.input = (...args) => {
    const F = inst.constructor;
    if (Array.isArray(args[0])) {
      return new F({
        type: "function",
        input: new $ZodTuple({
          type: "tuple",
          items: args[0],
          rest: args[1]
        }),
        output: inst._def.output
      });
    }
    return new F({
      type: "function",
      input: args[0],
      output: inst._def.output
    });
  };
  inst.output = (output) => {
    const F = inst.constructor;
    return new F({
      type: "function",
      input: inst._def.input,
      output
    });
  };
  return inst;
});
var $ZodPromise = /* @__PURE__ */ $constructor("$ZodPromise", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    return Promise.resolve(payload.value).then((inner) => def.innerType._zod.run({ value: inner, issues: [] }, ctx));
  };
});
var $ZodLazy = /* @__PURE__ */ $constructor("$ZodLazy", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "innerType", () => def.getter());
  defineLazy(inst._zod, "pattern", () => inst._zod.innerType?._zod?.pattern);
  defineLazy(inst._zod, "propValues", () => inst._zod.innerType?._zod?.propValues);
  defineLazy(inst._zod, "optin", () => inst._zod.innerType?._zod?.optin ?? undefined);
  defineLazy(inst._zod, "optout", () => inst._zod.innerType?._zod?.optout ?? undefined);
  inst._zod.parse = (payload, ctx) => {
    const inner = inst._zod.innerType;
    return inner._zod.run(payload, ctx);
  };
});
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r) => handleRefineResult(r, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      path: [...inst._zod.def.path ?? []],
      continue: !inst._zod.def.abort
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    nan: "NaN"
  };
  return (issue) => {
    switch (issue.code) {
      case "invalid_type": {
        const expected = TypeDictionary[issue.expected] ?? issue.expected;
        const receivedType = parsedType(issue.input);
        const received = TypeDictionary[receivedType] ?? receivedType;
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue.values, "|")}`;
      case "too_big": {
        const adj = issue.inclusive ? "<=" : "<";
        const sizing = getSizing(issue.origin);
        if (sizing)
          return `Too big: expected ${issue.origin ?? "value"} to have ${adj}${issue.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue.origin ?? "value"} to be ${adj}${issue.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue.inclusive ? ">=" : ">";
        const sizing = getSizing(issue.origin);
        if (sizing) {
          return `Too small: expected ${issue.origin} to have ${adj}${issue.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue.origin} to be ${adj}${issue.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue.keys.length > 1 ? "s" : ""}: ${joinValues(issue.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue.origin}`;
      case "invalid_union":
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/registries.js
var _a;
var $output = Symbol("ZodOutput");
var $input = Symbol("ZodInput");

class $ZodRegistry {
  constructor() {
    this._map = new WeakMap;
    this._idmap = new Map;
  }
  add(schema, ..._meta) {
    const meta = _meta[0];
    this._map.set(schema, meta);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.set(meta.id, schema);
    }
    return this;
  }
  clear() {
    this._map = new WeakMap;
    this._idmap = new Map;
    return this;
  }
  remove(schema) {
    const meta = this._map.get(schema);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.delete(meta.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : undefined;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
}
function registry() {
  return new $ZodRegistry;
}
(_a = globalThis).__zod_globalRegistry ?? (_a.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/api.js
function _string(Class, params) {
  return new Class({
    type: "string",
    ...normalizeParams(params)
  });
}
function _coercedString(Class, params) {
  return new Class({
    type: "string",
    coerce: true,
    ...normalizeParams(params)
  });
}
function _email(Class, params) {
  return new Class({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _guid(Class, params) {
  return new Class({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuid(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuidv4(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
function _uuidv6(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
function _uuidv7(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
function _url(Class, params) {
  return new Class({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _emoji2(Class, params) {
  return new Class({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _nanoid(Class, params) {
  return new Class({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid(Class, params) {
  return new Class({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid2(Class, params) {
  return new Class({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ulid(Class, params) {
  return new Class({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _xid(Class, params) {
  return new Class({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ksuid(Class, params) {
  return new Class({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv4(Class, params) {
  return new Class({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv6(Class, params) {
  return new Class({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv4(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv6(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64(Class, params) {
  return new Class({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64url(Class, params) {
  return new Class({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _e164(Class, params) {
  return new Class({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _jwt(Class, params) {
  return new Class({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _isoDateTime(Class, params) {
  return new Class({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDate(Class, params) {
  return new Class({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _isoTime(Class, params) {
  return new Class({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDuration(Class, params) {
  return new Class({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _number(Class, params) {
  return new Class({
    type: "number",
    checks: [],
    ...normalizeParams(params)
  });
}
function _coercedNumber(Class, params) {
  return new Class({
    type: "number",
    coerce: true,
    checks: [],
    ...normalizeParams(params)
  });
}
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
function _coercedBoolean(Class, params) {
  return new Class({
    type: "boolean",
    coerce: true,
    ...normalizeParams(params)
  });
}
function _coercedBigint(Class, params) {
  return new Class({
    type: "bigint",
    coerce: true,
    ...normalizeParams(params)
  });
}
function _undefined2(Class, params) {
  return new Class({
    type: "undefined",
    ...normalizeParams(params)
  });
}
function _null2(Class, params) {
  return new Class({
    type: "null",
    ...normalizeParams(params)
  });
}
function _any(Class) {
  return new Class({
    type: "any"
  });
}
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
function _coercedDate(Class, params) {
  return new Class({
    type: "date",
    coerce: true,
    ...normalizeParams(params)
  });
}
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
function _normalize(form) {
  return _overwrite((input) => input.normalize(form));
}
function _trim() {
  return _overwrite((input) => input.trim());
}
function _toLowerCase() {
  return _overwrite((input) => input.toLowerCase());
}
function _toUpperCase() {
  return _overwrite((input) => input.toUpperCase());
}
function _slugify() {
  return _overwrite((input) => slugify(input));
}
function _array(Class, element, params) {
  return new Class({
    type: "array",
    element,
    ...normalizeParams(params)
  });
}
function _custom(Class, fn, _params) {
  const norm = normalizeParams(_params);
  norm.abort ?? (norm.abort = true);
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...norm
  });
  return schema;
}
function _refine(Class, fn, _params) {
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
function _superRefine(fn) {
  const ch = _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  });
  return ch;
}
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/to-json-schema.js
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {}),
    io: params?.io ?? "output",
    counter: 0,
    seen: new Map,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    external: params?.external ?? undefined
  };
}
function process2(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: undefined, path: _params.path };
  ctx.seen.set(schema, result);
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      process2(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta = ctx.metadataRegistry.get(schema);
  if (meta)
    Object.assign(result.schema, meta);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && result.schema._prefault)
    (_a = result.schema).default ?? (_a.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const idToSchema = new Map;
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id) => id);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${id}` };
    }
    if (entry[1] === root) {
      return { ref: "#" };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + defId };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema = seen.schema;
    for (const key in schema) {
      delete schema[key];
    }
    schema.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error("Cycle detected: " + `#/${seen.cycle?.join("/")}/<root>` + '\n\nSet the `cycles` parameter to `"ref"` to resolve cyclical schemas with defs.');
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
        continue;
      }
    }
  }
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema = seen.def ?? seen.schema;
    const _cached = { ...schema };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema.allOf = schema.allOf ?? [];
        schema.allOf.push(refSchema);
      } else {
        Object.assign(schema, refSchema);
      }
      Object.assign(schema, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema,
      path: seen.path ?? []
    });
  };
  for (const entry of [...ctx.seen.entries()].reverse()) {
    flattenRef(entry[0]);
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {}
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  Object.assign(result, root.def ?? root.schema);
  const defs = ctx.external?.defs ?? {};
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (seen.def && seen.defId) {
      defs[seen.defId] = seen.def;
    }
  }
  if (ctx.external) {} else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: new Set };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/core/json-schema-processors.js
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
};
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time") {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const regexes = [...patterns];
    if (regexes.length === 1)
      json.pattern = regexes[0].source;
    else if (regexes.length > 1) {
      json.allOf = [
        ...regexes.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  const { minimum, maximum, format, multipleOf, exclusiveMaximum, exclusiveMinimum } = schema._zod.bag;
  if (typeof format === "string" && format.includes("int"))
    json.type = "integer";
  else
    json.type = "number";
  if (typeof exclusiveMinimum === "number") {
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  }
  if (typeof minimum === "number") {
    json.minimum = minimum;
    if (typeof exclusiveMinimum === "number" && ctx.target !== "draft-04") {
      if (exclusiveMinimum >= minimum)
        delete json.minimum;
      else
        delete json.exclusiveMinimum;
    }
  }
  if (typeof exclusiveMaximum === "number") {
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  }
  if (typeof maximum === "number") {
    json.maximum = maximum;
    if (typeof exclusiveMaximum === "number" && ctx.target !== "draft-04") {
      if (exclusiveMaximum <= maximum)
        delete json.maximum;
      else
        delete json.exclusiveMaximum;
    }
  }
  if (typeof multipleOf === "number")
    json.multipleOf = multipleOf;
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var bigintProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("BigInt cannot be represented in JSON Schema");
  }
};
var nullProcessor = (_schema, ctx, json, _params) => {
  if (ctx.target === "openapi-3.0") {
    json.type = "string";
    json.nullable = true;
    json.enum = [null];
  } else {
    json.type = "null";
  }
};
var undefinedProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Undefined cannot be represented in JSON Schema");
  }
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var anyProcessor = (_schema, _ctx, _json, _params) => {};
var unknownProcessor = (_schema, _ctx, _json, _params) => {};
var dateProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Date cannot be represented in JSON Schema");
  }
};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, _params) => {
  const def = schema._zod.def;
  const vals = [];
  for (const val of def.values) {
    if (val === undefined) {
      if (ctx.unrepresentable === "throw") {
        throw new Error("Literal `undefined` cannot be represented in JSON Schema");
      }
    } else if (typeof val === "bigint") {
      if (ctx.unrepresentable === "throw") {
        throw new Error("BigInt literals cannot be represented in JSON Schema");
      } else {
        vals.push(Number(val));
      }
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {} else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var customProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Custom types cannot be represented in JSON Schema");
  }
};
var functionProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Function types cannot be represented in JSON Schema");
  }
};
var transformProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Transforms cannot be represented in JSON Schema");
  }
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = process2(def.element, ctx, { ...params, path: [...params.path, "items"] });
};
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  json.properties = {};
  const shape = def.shape;
  for (const key in shape) {
    json.properties[key] = process2(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    });
  }
  const allKeys = new Set(Object.keys(shape));
  const requiredKeys = new Set([...allKeys].filter((key) => {
    const v = def.shape[key]._zod;
    if (ctx.io === "input") {
      return v.optin === undefined;
    } else {
      return v.optout === undefined;
    }
  }));
  if (requiredKeys.size > 0) {
    json.required = Array.from(requiredKeys);
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = process2(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => process2(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = process2(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = process2(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => ("allOf" in val) && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
};
var tupleProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "array";
  const prefixPath = ctx.target === "draft-2020-12" ? "prefixItems" : "items";
  const restPath = ctx.target === "draft-2020-12" ? "items" : ctx.target === "openapi-3.0" ? "items" : "additionalItems";
  const prefixItems = def.items.map((x, i) => process2(x, ctx, {
    ...params,
    path: [...params.path, prefixPath, i]
  }));
  const rest = def.rest ? process2(def.rest, ctx, {
    ...params,
    path: [...params.path, restPath, ...ctx.target === "openapi-3.0" ? [def.items.length] : []]
  }) : null;
  if (ctx.target === "draft-2020-12") {
    json.prefixItems = prefixItems;
    if (rest) {
      json.items = rest;
    }
  } else if (ctx.target === "openapi-3.0") {
    json.items = {
      anyOf: prefixItems
    };
    if (rest) {
      json.items.anyOf.push(rest);
    }
    json.minItems = prefixItems.length;
    if (!rest) {
      json.maxItems = prefixItems.length;
    }
  } else {
    json.items = prefixItems;
    if (rest) {
      json.additionalItems = rest;
    }
  }
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
};
var recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const keyBag = keyType._zod.bag;
  const patterns = keyBag?.patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      json.patternProperties[pattern.source] = valueSchema;
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = process2(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
    }
    json.additionalProperties = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  if (keyValues) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues;
    }
  }
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.default = JSON.parse(JSON.stringify(def.defaultValue));
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io === "input")
    json._prefault = JSON.parse(JSON.stringify(def.defaultValue));
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(undefined);
  } catch {
    throw new Error("Dynamic catch values are not supported in JSON Schema");
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const innerType = ctx.io === "input" ? def.in._zod.def.type === "transform" ? def.out : def.in : def.out;
  process2(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var promiseProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var lazyProcessor = (schema, ctx, _json, params) => {
  const innerType = schema._zod.innerType;
  process2(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/iso.js
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function date2(params) {
  return _isoDate(ZodISODate, params);
}
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/errors.js
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  Object.defineProperties(inst, {
    format: {
      value: (mapper) => formatError(inst, mapper)
    },
    flatten: {
      value: (mapper) => flattenError(inst, mapper)
    },
    addIssue: {
      value: (issue) => {
        inst.issues.push(issue);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
    },
    addIssues: {
      value: (issues) => {
        inst.issues.push(...issues);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
    },
    isEmpty: {
      get() {
        return inst.issues.length === 0;
      }
    }
  });
};
var ZodError = $constructor("ZodError", initializer2);
var ZodRealError = $constructor("ZodError", initializer2, {
  Parent: Error
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/parse.js
var parse3 = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync2 = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse2 = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync2 = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/schemas.js
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  $ZodType.init(inst, def);
  Object.assign(inst["~standard"], {
    jsonSchema: {
      input: createStandardJSONSchemaMethod(inst, "input"),
      output: createStandardJSONSchemaMethod(inst, "output")
    }
  });
  inst.toJSONSchema = createToJSONSchemaMethod(inst, {});
  inst.def = def;
  inst.type = def.type;
  Object.defineProperty(inst, "_def", { value: def });
  inst.check = (...checks) => {
    return inst.clone(mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...checks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), {
      parent: true
    });
  };
  inst.with = inst.check;
  inst.clone = (def, params) => clone(inst, def, params);
  inst.brand = () => inst;
  inst.register = (reg, meta) => {
    reg.add(inst, meta);
    return inst;
  };
  inst.parse = (data, params) => parse3(inst, data, params, { callee: inst.parse });
  inst.safeParse = (data, params) => safeParse2(inst, data, params);
  inst.parseAsync = async (data, params) => parseAsync2(inst, data, params, { callee: inst.parseAsync });
  inst.safeParseAsync = async (data, params) => safeParseAsync2(inst, data, params);
  inst.spa = inst.safeParseAsync;
  inst.encode = (data, params) => encode(inst, data, params);
  inst.decode = (data, params) => decode(inst, data, params);
  inst.encodeAsync = async (data, params) => encodeAsync(inst, data, params);
  inst.decodeAsync = async (data, params) => decodeAsync(inst, data, params);
  inst.safeEncode = (data, params) => safeEncode(inst, data, params);
  inst.safeDecode = (data, params) => safeDecode(inst, data, params);
  inst.safeEncodeAsync = async (data, params) => safeEncodeAsync(inst, data, params);
  inst.safeDecodeAsync = async (data, params) => safeDecodeAsync(inst, data, params);
  inst.refine = (check, params) => inst.check(refine(check, params));
  inst.superRefine = (refinement) => inst.check(superRefine(refinement));
  inst.overwrite = (fn) => inst.check(_overwrite(fn));
  inst.optional = () => optional(inst);
  inst.exactOptional = () => exactOptional(inst);
  inst.nullable = () => nullable(inst);
  inst.nullish = () => optional(nullable(inst));
  inst.nonoptional = (params) => nonoptional(inst, params);
  inst.array = () => array(inst);
  inst.or = (arg) => union([inst, arg]);
  inst.and = (arg) => intersection(inst, arg);
  inst.transform = (tx) => pipe(inst, transform(tx));
  inst.default = (def) => _default(inst, def);
  inst.prefault = (def) => prefault(inst, def);
  inst.catch = (params) => _catch(inst, params);
  inst.pipe = (target) => pipe(inst, target);
  inst.readonly = () => readonly(inst);
  inst.describe = (description) => {
    const cl = inst.clone();
    globalRegistry.add(cl, { description });
    return cl;
  };
  Object.defineProperty(inst, "description", {
    get() {
      return globalRegistry.get(inst)?.description;
    },
    configurable: true
  });
  inst.meta = (...args) => {
    if (args.length === 0) {
      return globalRegistry.get(inst);
    }
    const cl = inst.clone();
    globalRegistry.add(cl, args[0]);
    return cl;
  };
  inst.isOptional = () => inst.safeParse(undefined).success;
  inst.isNullable = () => inst.safeParse(null).success;
  inst.apply = (fn) => fn(inst);
  return inst;
});
var _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
  const bag = inst._zod.bag;
  inst.format = bag.format ?? null;
  inst.minLength = bag.minimum ?? null;
  inst.maxLength = bag.maximum ?? null;
  inst.regex = (...args) => inst.check(_regex(...args));
  inst.includes = (...args) => inst.check(_includes(...args));
  inst.startsWith = (...args) => inst.check(_startsWith(...args));
  inst.endsWith = (...args) => inst.check(_endsWith(...args));
  inst.min = (...args) => inst.check(_minLength(...args));
  inst.max = (...args) => inst.check(_maxLength(...args));
  inst.length = (...args) => inst.check(_length(...args));
  inst.nonempty = (...args) => inst.check(_minLength(1, ...args));
  inst.lowercase = (params) => inst.check(_lowercase(params));
  inst.uppercase = (params) => inst.check(_uppercase(params));
  inst.trim = () => inst.check(_trim());
  inst.normalize = (...args) => inst.check(_normalize(...args));
  inst.toLowerCase = () => inst.check(_toLowerCase());
  inst.toUpperCase = () => inst.check(_toUpperCase());
  inst.slugify = () => inst.check(_slugify());
});
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
  inst.email = (params) => inst.check(_email(ZodEmail, params));
  inst.url = (params) => inst.check(_url(ZodURL, params));
  inst.jwt = (params) => inst.check(_jwt(ZodJWT, params));
  inst.emoji = (params) => inst.check(_emoji2(ZodEmoji, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.uuid = (params) => inst.check(_uuid(ZodUUID, params));
  inst.uuidv4 = (params) => inst.check(_uuidv4(ZodUUID, params));
  inst.uuidv6 = (params) => inst.check(_uuidv6(ZodUUID, params));
  inst.uuidv7 = (params) => inst.check(_uuidv7(ZodUUID, params));
  inst.nanoid = (params) => inst.check(_nanoid(ZodNanoID, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.cuid = (params) => inst.check(_cuid(ZodCUID, params));
  inst.cuid2 = (params) => inst.check(_cuid2(ZodCUID2, params));
  inst.ulid = (params) => inst.check(_ulid(ZodULID, params));
  inst.base64 = (params) => inst.check(_base64(ZodBase64, params));
  inst.base64url = (params) => inst.check(_base64url(ZodBase64URL, params));
  inst.xid = (params) => inst.check(_xid(ZodXID, params));
  inst.ksuid = (params) => inst.check(_ksuid(ZodKSUID, params));
  inst.ipv4 = (params) => inst.check(_ipv4(ZodIPv4, params));
  inst.ipv6 = (params) => inst.check(_ipv6(ZodIPv6, params));
  inst.cidrv4 = (params) => inst.check(_cidrv4(ZodCIDRv4, params));
  inst.cidrv6 = (params) => inst.check(_cidrv6(ZodCIDRv6, params));
  inst.e164 = (params) => inst.check(_e164(ZodE164, params));
  inst.datetime = (params) => inst.check(datetime2(params));
  inst.date = (params) => inst.check(date2(params));
  inst.time = (params) => inst.check(time2(params));
  inst.duration = (params) => inst.check(duration2(params));
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function uuid2(params) {
  return _uuid(ZodUUID, params);
}
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
  inst.gt = (value, params) => inst.check(_gt(value, params));
  inst.gte = (value, params) => inst.check(_gte(value, params));
  inst.min = (value, params) => inst.check(_gte(value, params));
  inst.lt = (value, params) => inst.check(_lt(value, params));
  inst.lte = (value, params) => inst.check(_lte(value, params));
  inst.max = (value, params) => inst.check(_lte(value, params));
  inst.int = (params) => inst.check(int(params));
  inst.safe = (params) => inst.check(int(params));
  inst.positive = (params) => inst.check(_gt(0, params));
  inst.nonnegative = (params) => inst.check(_gte(0, params));
  inst.negative = (params) => inst.check(_lt(0, params));
  inst.nonpositive = (params) => inst.check(_lte(0, params));
  inst.multipleOf = (value, params) => inst.check(_multipleOf(value, params));
  inst.step = (value, params) => inst.check(_multipleOf(value, params));
  inst.finite = () => inst;
  const bag = inst._zod.bag;
  inst.minValue = Math.max(bag.minimum ?? Number.NEGATIVE_INFINITY, bag.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) ?? null;
  inst.maxValue = Math.min(bag.maximum ?? Number.POSITIVE_INFINITY, bag.exclusiveMaximum ?? Number.POSITIVE_INFINITY) ?? null;
  inst.isInt = (bag.format ?? "").includes("int") || Number.isSafeInteger(bag.multipleOf ?? 0.5);
  inst.isFinite = true;
  inst.format = bag.format ?? null;
});
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodBigInt = /* @__PURE__ */ $constructor("ZodBigInt", (inst, def) => {
  $ZodBigInt.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => bigintProcessor(inst, ctx, json, params);
  inst.gte = (value, params) => inst.check(_gte(value, params));
  inst.min = (value, params) => inst.check(_gte(value, params));
  inst.gt = (value, params) => inst.check(_gt(value, params));
  inst.gte = (value, params) => inst.check(_gte(value, params));
  inst.min = (value, params) => inst.check(_gte(value, params));
  inst.lt = (value, params) => inst.check(_lt(value, params));
  inst.lte = (value, params) => inst.check(_lte(value, params));
  inst.max = (value, params) => inst.check(_lte(value, params));
  inst.positive = (params) => inst.check(_gt(BigInt(0), params));
  inst.negative = (params) => inst.check(_lt(BigInt(0), params));
  inst.nonpositive = (params) => inst.check(_lte(BigInt(0), params));
  inst.nonnegative = (params) => inst.check(_gte(BigInt(0), params));
  inst.multipleOf = (value, params) => inst.check(_multipleOf(value, params));
  const bag = inst._zod.bag;
  inst.minValue = bag.minimum ?? null;
  inst.maxValue = bag.maximum ?? null;
  inst.format = bag.format ?? null;
});
var ZodUndefined = /* @__PURE__ */ $constructor("ZodUndefined", (inst, def) => {
  $ZodUndefined.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => undefinedProcessor(inst, ctx, json, params);
});
function _undefined3(params) {
  return _undefined2(ZodUndefined, params);
}
var ZodNull = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
  $ZodNull.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullProcessor(inst, ctx, json, params);
});
function _null3(params) {
  return _null2(ZodNull, params);
}
var ZodAny = /* @__PURE__ */ $constructor("ZodAny", (inst, def) => {
  $ZodAny.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => anyProcessor(inst, ctx, json, params);
});
function any() {
  return _any(ZodAny);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodDate = /* @__PURE__ */ $constructor("ZodDate", (inst, def) => {
  $ZodDate.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => dateProcessor(inst, ctx, json, params);
  inst.min = (value, params) => inst.check(_gte(value, params));
  inst.max = (value, params) => inst.check(_lte(value, params));
  const c = inst._zod.bag;
  inst.minDate = c.minimum ? new Date(c.minimum) : null;
  inst.maxDate = c.maximum ? new Date(c.maximum) : null;
});
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
  inst.min = (minLength, params) => inst.check(_minLength(minLength, params));
  inst.nonempty = (params) => inst.check(_minLength(1, params));
  inst.max = (maxLength, params) => inst.check(_maxLength(maxLength, params));
  inst.length = (len, params) => inst.check(_length(len, params));
  inst.unwrap = () => inst.element;
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  defineLazy(inst, "shape", () => {
    return def.shape;
  });
  inst.keyof = () => _enum(Object.keys(inst._zod.def.shape));
  inst.catchall = (catchall) => inst.clone({ ...inst._zod.def, catchall });
  inst.passthrough = () => inst.clone({ ...inst._zod.def, catchall: unknown() });
  inst.loose = () => inst.clone({ ...inst._zod.def, catchall: unknown() });
  inst.strict = () => inst.clone({ ...inst._zod.def, catchall: never() });
  inst.strip = () => inst.clone({ ...inst._zod.def, catchall: undefined });
  inst.extend = (incoming) => {
    return extend(inst, incoming);
  };
  inst.safeExtend = (incoming) => {
    return safeExtend(inst, incoming);
  };
  inst.merge = (other) => merge(inst, other);
  inst.pick = (mask) => pick(inst, mask);
  inst.omit = (mask) => omit(inst, mask);
  inst.partial = (...args) => partial(ZodOptional, inst, args[0]);
  inst.required = (...args) => required(ZodNonOptional, inst, args[0]);
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodObject(def);
}
function looseObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: unknown(),
    ...normalizeParams(params)
  });
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...normalizeParams(params)
  });
}
var ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
  ZodUnion.init(inst, def);
  $ZodDiscriminatedUnion.init(inst, def);
});
function discriminatedUnion(discriminator, options, params) {
  return new ZodDiscriminatedUnion({
    type: "union",
    options,
    discriminator,
    ...normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodTuple = /* @__PURE__ */ $constructor("ZodTuple", (inst, def) => {
  $ZodTuple.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => tupleProcessor(inst, ctx, json, params);
  inst.rest = (rest) => inst.clone({
    ...inst._zod.def,
    rest
  });
});
function tuple(items, _paramsOrRest, _params) {
  const hasRest = _paramsOrRest instanceof $ZodType;
  const params = hasRest ? _params : _paramsOrRest;
  const rest = hasRest ? _paramsOrRest : null;
  return new ZodTuple({
    type: "tuple",
    items,
    rest,
    ...normalizeParams(params)
  });
}
var ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params)
  });
}
function partialRecord(keyType, valueType, params) {
  const k = clone(keyType);
  k._zod.values = undefined;
  return new ZodRecord({
    type: "record",
    keyType: k,
    valueType,
    ...normalizeParams(params)
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = Object.values(def.entries);
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output) => {
        payload.value = output;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : () => catchValue
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
  });
}
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodLazy = /* @__PURE__ */ $constructor("ZodLazy", (inst, def) => {
  $ZodLazy.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => lazyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.getter();
});
function lazy(getter) {
  return new ZodLazy({
    type: "lazy",
    getter
  });
}
var ZodPromise = /* @__PURE__ */ $constructor("ZodPromise", (inst, def) => {
  $ZodPromise.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => promiseProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function promise(innerType) {
  return new ZodPromise({
    type: "promise",
    innerType
  });
}
var ZodFunction = /* @__PURE__ */ $constructor("ZodFunction", (inst, def) => {
  $ZodFunction.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => functionProcessor(inst, ctx, json, params);
});
function _function(params) {
  return new ZodFunction({
    type: "function",
    input: Array.isArray(params?.input) ? tuple(params?.input) : params?.input ?? array(unknown()),
    output: params?.output ?? unknown()
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function custom(fn, _params) {
  return _custom(ZodCustom, fn ?? (() => true), _params);
}
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn) {
  return _superRefine(fn);
}
function _instanceof(cls, params = {}) {
  const inst = new ZodCustom({
    type: "custom",
    check: "custom",
    fn: (data) => data instanceof cls,
    abort: true,
    ...normalizeParams(params)
  });
  inst._zod.bag.Class = cls;
  inst._zod.check = (payload) => {
    if (!(payload.value instanceof cls)) {
      payload.issues.push({
        code: "invalid_type",
        expected: cls.name,
        input: payload.value,
        inst,
        path: [...inst._zod.def.path ?? []]
      });
    }
  };
  return inst;
}
function json(params) {
  const jsonSchema = lazy(() => {
    return union([string2(params), number2(), boolean2(), _null3(), array(jsonSchema), record(string2(), jsonSchema)]);
  });
  return jsonSchema;
}
function preprocess(fn, schema) {
  return pipe(transform(fn), schema);
}
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/coerce.js
var exports_coerce = {};
__export(exports_coerce, {
  bigint: () => bigint2,
  boolean: () => boolean3,
  date: () => date3,
  number: () => number3,
  string: () => string3
});
function string3(params) {
  return _coercedString(ZodString, params);
}
function number3(params) {
  return _coercedNumber(ZodNumber, params);
}
function boolean3(params) {
  return _coercedBoolean(ZodBoolean, params);
}
function bigint2(params) {
  return _coercedBigint(ZodBigInt, params);
}
function date3(params) {
  return _coercedDate(ZodDate, params);
}

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/zod/v4/classic/external.js
config(en_default());
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/kitcore/dist/index.mjs
import {
  AsyncLocalStorage
} from "node:async_hooks";
function createDeprecationLogger(tag) {
  const loggedDeprecations = /* @__PURE__ */ new Set;
  return {
    logDeprecation(message) {
      if (loggedDeprecations.has(message))
        return;
      loggedDeprecations.add(message);
      console.warn(`[${tag}] Deprecation: ${message}`);
    },
    resetDeprecationWarnings() {
      loggedDeprecations.clear();
    }
  };
}
var { logDeprecation, resetDeprecationWarnings } = createDeprecationLogger("core");
function createStabilityNoticeLogger(tag) {
  const loggedNotices = /* @__PURE__ */ new Set;
  return {
    logStabilityNotice(message) {
      if (loggedNotices.has(message))
        return;
      loggedNotices.add(message);
      console.warn(`[${tag}] ${message}`);
    },
    resetStabilityNotices() {
      loggedNotices.clear();
    }
  };
}
var { logStabilityNotice, resetStabilityNotices } = createStabilityNoticeLogger("core");
var CONTEXT = Symbol.for("kitcore.context");
function parseId(id) {
  const at = id.lastIndexOf("/");
  return at === -1 ? { name: id, namespace: undefined } : { name: id.slice(at + 1), namespace: id.slice(0, at) };
}
function makeId(name, namespace, kind = "leaf") {
  validateName(name, kind);
  if (namespace !== undefined)
    validateNamespace(namespace);
  return namespace ? `${namespace}/${name}` : name;
}
var NAME_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
var SEGMENT_RE = /^@?[A-Za-z0-9._-]+$/;
function validateName(name, kind) {
  if (name === "")
    throw new Error("Plugin name must not be empty.");
  if (kind === "leaf") {
    if (!NAME_RE.test(name)) {
      throw new Error(`Plugin name "${name}" must be a valid JS identifier (it is the binding name).`);
    }
  } else if (!SEGMENT_RE.test(name)) {
    throw new Error(`Plugin name "${name}" must be package-like (letters, digits, ".", "_", "-", optional leading "@") with no "/".`);
  }
}
function validateNamespace(namespace) {
  if (namespace === "")
    throw new Error("Plugin namespace must not be empty.");
  for (const segment of namespace.split("/")) {
    if (!SEGMENT_RE.test(segment)) {
      throw new Error(`Plugin namespace "${namespace}" is invalid: each "/"-separated segment must be package-like (letters, digits, ".", "_", "-", optional leading "@").`);
    }
  }
}
function isStandIn(plugin) {
  return (plugin.pluginType === "method" || plugin.pluginType === "property" || plugin.pluginType === "aggregate") && plugin.standIn === true;
}
function pickDefined(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source[key] !== undefined)
      out[key] = source[key];
  }
  return out;
}
var METHOD_META_KEYS = Object.keys({
  description: true,
  categories: true,
  packages: true,
  stability: true,
  experimental: true,
  deprecation: true,
  type: true,
  itemType: true,
  returnType: true,
  confirm: true,
  aliases: true,
  supportsJsonOutput: true
});
var PROPERTY_META_KEYS = Object.keys({
  description: true,
  categories: true,
  packages: true,
  stability: true,
  experimental: true,
  deprecation: true
});
var PLUGIN_TYPES = new Set(Object.keys({
  method: true,
  property: true,
  aggregate: true,
  hook: true,
  "method-override": true
}));
function assertKnownPluginType({
  plugin,
  where
}) {
  const { pluginType, id } = plugin;
  if (PLUGIN_TYPES.has(pluginType))
    return;
  throw new Error(`${where}: "${id}" has unknown pluginType "${pluginType}". A descriptor comes from a \`define*\` factory.`);
}
function assertDescriptorShape(value, { where, arrayFix }) {
  const pluginType = value?.pluginType;
  if (typeof pluginType !== "string") {
    const got = Array.isArray(value) ? `an array of ${value.length}. ${arrayFix}` : typeof value === "function" ? "a function, which was the old `(sdk) => provides` plugin shape" : `${value === null ? "null" : typeof value} with no \`pluginType\``;
    throw new Error(`${where}: expected a plugin descriptor built by a \`define*\` factory, but got ${got}.`);
  }
  assertKnownPluginType({ plugin: value, where });
}
function assertPluginArgument(plugin, { caller, asRoot }) {
  assertDescriptorShape(plugin, {
    where: caller,
    arrayFix: asRoot ? "Wrap them in definePlugin({ exports })" : "Add each entry in its own call"
  });
  const { id, pluginType } = plugin;
  if (isStandIn(plugin)) {
    throw new Error(`${caller}: "${id}" is a declare* stand-in, which declares a dependency rather than providing one, so there is nothing to ${asRoot ? "build" : "add"}. Pass the real plugin that implements this id.`);
  }
  if (!asRoot)
    return;
  if (pluginType === "hook") {
    throw new Error(`createSdk: "${id}" is a defineHook. A hook contributes wraps and observers and surfaces nothing, so it cannot be a root. Export it from a definePlugin and build that instead.`);
  }
  if (pluginType === "method-override") {
    throw new Error(`createSdk: "${id}" is an override. It patches a method that another plugin defines, so it cannot be a root. Put it in a definePlugin's \`imports\` alongside the plugin it patches.`);
  }
}
function normalizeImports({
  imports: deps,
  owner
}) {
  if (!deps)
    return { plugins: [], bindings: [] };
  const seen = /* @__PURE__ */ new Map;
  const bindings = [];
  const add = (binding, id, optional) => {
    const priorId = seen.get(binding);
    if (priorId !== undefined && priorId !== id) {
      throw new Error(`Import binding "${binding}" is declared twice. Two different plugins ("${priorId}" and "${id}") bind the same name; wrap one in selectExports to rename it.`);
    }
    if (priorId === undefined) {
      seen.set(binding, id);
      bindings.push(optional ? { binding, id, optional } : { binding, id });
    }
  };
  deps.forEach((plugin, index) => {
    assertDescriptorShape(plugin, {
      where: `${owner}, imports[${index}]`,
      arrayFix: "Spread it into the list"
    });
  });
  for (const plugin of deps) {
    if (plugin.pluginType === "aggregate") {
      for (const [binding, child] of Object.entries(plugin.exports)) {
        add(binding, child.id);
      }
    } else if (plugin.pluginType === "hook" || plugin.pluginType === "method-override") {} else {
      add(plugin.name, plugin.id, plugin.optional);
    }
  }
  return { plugins: deps, bindings };
}
function formatDynamicMemberName(path) {
  return path.map((seg) => typeof seg === "string" ? seg : `{${seg.param}}`).join(".");
}
function collectDynamicMembers(members) {
  if (!members?.length)
    return;
  return members.map((member) => {
    const root = member.path[0];
    if (typeof root !== "string") {
      throw new Error("defineProperty: a dynamicMember path must start with a literal segment (the owning binding), not a { param }.");
    }
    const { path, ...fields } = member;
    return {
      ...fields,
      name: formatDynamicMemberName(path),
      rootBinding: root
    };
  });
}
function defineMethod(configOrRef, refConfig) {
  const config = refConfig === undefined ? configOrRef : {
    ...refConfig,
    name: configOrRef.name,
    namespace: configOrRef.namespace
  };
  const deps = normalizeImports({
    imports: config.imports,
    owner: `defineMethod "${config.name}"`
  });
  return {
    ...config,
    pluginType: "method",
    id: makeId(config.name, config.namespace),
    imports: deps.plugins,
    importBindings: deps.bindings
  };
}
function assertRequirementPaths(requirements) {
  if (!requirements)
    return;
  for (const requirement of requirements) {
    if (typeof requirement !== "string" && requirement.length === 0) {
      throw new Error("defineResolver: a requireParameters path must name at least one segment. An empty path names no parameter, and the engine would read it as already satisfied.");
    }
  }
}
function defineResolver(config) {
  const deps = normalizeImports({
    imports: config.imports,
    owner: "defineResolver"
  });
  const base = { imports: deps.plugins, importBindings: deps.bindings };
  assertRequirementPaths(config.requireParameters);
  const gates = {
    requireParameters: config.requireParameters
  };
  switch (config.type) {
    case "static":
      return {
        ...base,
        ...gates,
        type: "static",
        inputType: config.inputType,
        placeholder: config.placeholder
      };
    case "constant":
      return { ...base, ...gates, type: "constant", value: config.value };
    case "info":
      return { ...base, type: "info", text: config.text ?? "" };
    case "object":
      return {
        ...base,
        ...gates,
        type: "object",
        properties: config.properties,
        definitions: config.definitions,
        getProperties: config.getProperties,
        additionalKeys: config.additionalKeys
      };
    case "array":
      return {
        ...base,
        ...gates,
        type: "array",
        items: config.items,
        minItems: config.minItems,
        maxItems: config.maxItems,
        itemValueType: config.itemValueType,
        definitions: config.definitions
      };
    default:
      return {
        ...base,
        ...gates,
        type: "dynamic",
        inputType: config.inputType,
        placeholder: config.placeholder,
        getContext: config.getContext,
        listItems: config.listItems,
        prompt: config.prompt,
        validate: config.validate,
        tryResolveWithoutPrompt: config.tryResolveWithoutPrompt,
        tryResolveFromSearch: config.tryResolveFromSearch
      };
  }
}
function defineFormatter(config) {
  const deps = normalizeImports({
    imports: config.imports,
    owner: "defineFormatter"
  });
  return {
    imports: deps.plugins,
    importBindings: deps.bindings,
    getContext: config.getContext,
    format: config.format
  };
}
function declareMethod(config) {
  const { name, namespace } = parseId(config.id);
  const id = makeId(name, namespace);
  return {
    pluginType: "method",
    name,
    namespace,
    id,
    standIn: true,
    imports: [],
    importBindings: [],
    run: () => {
      throw new Error(`Plugin "${id}" is a stand-in (declareMethod) with no implementation. Register the real plugin under this id.`);
    }
  };
}
function defineProperty(config, refConfig) {
  const cfg = refConfig === undefined ? config : {
    ...refConfig,
    name: config.name,
    namespace: config.namespace
  };
  const deps = normalizeImports({
    imports: cfg.imports,
    owner: `defineProperty "${cfg.name}"`
  });
  return {
    ...cfg,
    pluginType: "property",
    id: makeId(cfg.name, cfg.namespace),
    imports: deps.plugins,
    importBindings: deps.bindings,
    dynamicMembers: collectDynamicMembers(cfg.dynamicMembers)
  };
}
function declareProperty(config) {
  const { name, namespace } = parseId(config.id);
  return {
    pluginType: "property",
    name,
    namespace,
    id: makeId(name, namespace),
    standIn: true,
    imports: [],
    importBindings: []
  };
}
function declareOptionalProperty(config) {
  const { name, namespace } = parseId(config.id);
  return {
    pluginType: "property",
    name,
    namespace,
    id: makeId(name, namespace),
    standIn: true,
    optional: true,
    imports: [],
    importBindings: []
  };
}
function declareDefault({
  plugin
}) {
  return { ...plugin, defaultSource: plugin };
}
function defineHook(config) {
  const deps = normalizeImports({
    imports: config.imports,
    owner: `defineHook "${config.name}"`
  });
  return {
    pluginType: "hook",
    name: config.name,
    namespace: config.namespace,
    id: makeId(config.name, config.namespace),
    imports: deps.plugins,
    importBindings: deps.bindings,
    setup: config.setup,
    dispose: config.dispose,
    wrap: config.wrap,
    observe: config.observe,
    annotator: config.annotator
  };
}
function definePlugin(config) {
  const owner = `definePlugin "${config.name}"`;
  const deps = normalizeImports({ imports: config.imports, owner });
  config.exports?.forEach((element, index) => {
    assertDescriptorShape(element, {
      where: `${owner}, exports[${index}]`,
      arrayFix: "Spread it into the list"
    });
  });
  return {
    pluginType: "aggregate",
    name: config.name,
    namespace: config.namespace,
    id: makeId(config.name, config.namespace, "aggregate"),
    imports: [...deps.plugins, ...exportedAggregateImports(config.exports)],
    importBindings: deps.bindings,
    exports: normalizeExports(config.exports)
  };
}
function exportedAggregateImports(exports) {
  if (!exports)
    return [];
  const out = [];
  for (const element of exports) {
    if (element.pluginType === "aggregate")
      out.push(...element.imports);
  }
  return out;
}
function normalizeExports(exports) {
  const out = /* @__PURE__ */ Object.create(null);
  if (!exports)
    return out;
  const add = (binding, leaf) => {
    const existing = out[binding];
    if (existing && existing.id !== leaf.id) {
      throw new Error(`definePlugin: duplicate export binding "${binding}". Two different plugins ("${existing.id}" and "${leaf.id}") bind the same name; wrap one in selectExports to rename it.`);
    }
    out[binding] = leaf;
  };
  for (const element of exports) {
    if (element.pluginType === "aggregate") {
      for (const [binding, child] of Object.entries(element.exports)) {
        add(binding, child);
      }
    } else {
      add(element.name, element);
    }
  }
  return out;
}
function toTitleCase(input) {
  return input.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim().split(" ").map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}
function toSnakeCase(input) {
  let result = input.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s\-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").toLowerCase();
  if (/^[0-9]/.test(result)) {
    result = "_" + result;
  }
  return result;
}
function pluralize(word) {
  if (/s$/i.test(word))
    return word;
  if (/[bcdfghjklmnpqrstvwxz]y$/i.test(word)) {
    return word.slice(0, -1) + "ies";
  }
  return word + "s";
}
function pluralizeLastWord(title) {
  const words = title.split(" ");
  return [...words.slice(0, -1), pluralize(words[words.length - 1])].join(" ");
}
function canonicalInputSchema(schema) {
  if (schema instanceof ZodUnion) {
    return schema.options[0];
  }
  return schema;
}
function withPositional(schema) {
  Object.assign(schema._zod.def, {
    positionalMeta: { positional: true }
  });
  return schema;
}
function openEnum(values, description) {
  return union([_enum(values), string2()]).describe(description);
}
var STABILITY_LEVELS = ["stable", "beta", "experimental"];
function normalizeStability(meta) {
  if (meta.stability !== undefined) {
    return STABILITY_LEVELS.includes(meta.stability) ? meta.stability : "experimental";
  }
  return meta.experimental ? "experimental" : "stable";
}
function resolveCategoryDefinition(ref) {
  const def = typeof ref === "string" ? { key: ref } : ref;
  const title = def.title ?? toTitleCase(def.key);
  return {
    key: def.key,
    title,
    titlePlural: def.titlePlural ?? pluralizeLastWord(title)
  };
}
function buildRegistry({
  sdk,
  sources,
  packageFilter
}) {
  const definitionsByKey = /* @__PURE__ */ new Map;
  const objectDeclaredKeys = /* @__PURE__ */ new Set;
  for (const m of Object.values(sources)) {
    for (const ref of m.categories ?? []) {
      const key = typeof ref === "string" ? ref : ref.key;
      if (typeof ref === "object") {
        objectDeclaredKeys.add(key);
        definitionsByKey.set(key, resolveCategoryDefinition(ref));
      } else if (!objectDeclaredKeys.has(key)) {
        definitionsByKey.set(key, resolveCategoryDefinition(ref));
      }
    }
  }
  if (!definitionsByKey.has("other")) {
    definitionsByKey.set("other", resolveCategoryDefinition("other"));
  }
  const knownCategories = Array.from(definitionsByKey.keys());
  const functions = Object.keys(sources).filter((key) => {
    const property = sdk[key];
    if (typeof property === "function")
      return true;
    const [rootKey] = key.split(".");
    const rootProperty = sdk[rootKey];
    return typeof rootProperty === "object" && rootProperty !== null;
  }).map((key) => {
    const m = sources[key];
    const stability = normalizeStability(m);
    return {
      name: key,
      description: m.description,
      type: m.type,
      itemType: m.itemType,
      returnType: m.returnType,
      inputSchema: canonicalInputSchema(m.inputSchema),
      outputSchema: m.outputSchema,
      positional: m.positional,
      skipInputValidation: m.skipInputValidation,
      categories: (m.categories ?? []).map((c) => typeof c === "string" ? c : c.key),
      resolvers: m.resolvers,
      formatter: m.formatter,
      stability,
      experimental: stability === "experimental",
      packages: m.packages,
      confirm: m.confirm ?? (m.type === "delete" ? "delete" : undefined),
      deprecation: m.deprecation,
      aliases: m.aliases,
      supportsJsonOutput: m.supportsJsonOutput ?? true
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const filteredFunctions = packageFilter ? functions.filter((f) => !f.packages || f.packages.includes(packageFilter)) : functions;
  const filteredCategories = knownCategories.slice().sort((a, b) => {
    if (a === "other")
      return 1;
    if (b === "other")
      return -1;
    return definitionsByKey.get(a).title.localeCompare(definitionsByKey.get(b).title);
  }).map((categoryKey) => {
    const categoryFunctions = filteredFunctions.filter((f) => f.categories.includes(categoryKey) || categoryKey === "other" && !f.categories.some((c) => knownCategories.includes(c))).map((f) => f.name).sort();
    const def = definitionsByKey.get(categoryKey);
    return {
      key: categoryKey,
      title: def.title,
      titlePlural: def.titlePlural,
      functions: categoryFunctions
    };
  }).filter((category) => category.functions.length > 0);
  return { functions: filteredFunctions, categories: filteredCategories };
}
function methodMetaOf(entry) {
  const meta = pickDefined(entry, METHOD_META_KEYS);
  return Object.keys(meta).length > 0 ? meta : undefined;
}
function propertyMetaOf(entry) {
  const meta = pickDefined(entry, PROPERTY_META_KEYS);
  return Object.keys(meta).length > 0 ? meta : undefined;
}
function isDescribed(entry) {
  const meta = entry.pluginType === "method" ? methodMetaOf(entry) : propertyMetaOf(entry);
  return meta !== undefined;
}
function foldDynamicMembers(entry, surfaceBindings, sources) {
  if (entry.pluginType !== "property" || !entry.dynamicMembers)
    return;
  for (const member of entry.dynamicMembers) {
    if (!surfaceBindings.has(member.rootBinding)) {
      throw new Error(`dynamicMember "${member.name}": its root "${member.rootBinding}" is not a surfaced member. A dynamic member's path must start with a real binding.`);
    }
    sources[member.name] = member;
  }
}
function collectRegistrySources(context) {
  const sources = /* @__PURE__ */ Object.create(null);
  const entries = [];
  for (const [binding, id] of Object.entries(context.surface)) {
    const entry = context.plugins[id];
    if (entry?.pluginType !== "method" && entry?.pluginType !== "property") {
      continue;
    }
    entries.push(entry);
    if (isDescribed(entry))
      sources[binding] = entry;
  }
  const surfaceBindings = new Set(Object.keys(context.surface));
  for (const entry of entries) {
    foldDynamicMembers(entry, surfaceBindings, sources);
  }
  return sources;
}
var REGISTRY_CACHE = Symbol.for("kitcore.registryCache");
function freezeContainers(registry) {
  Object.freeze(registry.functions);
  for (const category of registry.categories) {
    Object.freeze(category.functions);
    Object.freeze(category);
  }
  Object.freeze(registry.categories);
  return Object.freeze(registry);
}
function getCachedRegistry(context, packageFilter) {
  const key = packageFilter ?? "";
  const caching = context;
  let byFilter = caching[REGISTRY_CACHE];
  if (!byFilter) {
    byFilter = /* @__PURE__ */ new Map;
    caching[REGISTRY_CACHE] = byFilter;
  }
  let registry = byFilter.get(key);
  if (!registry) {
    registry = freezeContainers(buildSurfaceRegistry(context, packageFilter));
    byFilter.set(key, registry);
  }
  return registry;
}
function buildSurfaceRegistry(context, packageFilter) {
  const surface = {};
  for (const [binding, id] of Object.entries(context.surface)) {
    const entry = context.plugins[id];
    if (entry?.pluginType !== "method" && entry?.pluginType !== "property") {
      continue;
    }
    surface[binding] = entry.pluginType === "property" && entry.getValue ? entry.getValue() : entry.value;
  }
  return buildRegistry({
    sdk: surface,
    sources: collectRegistrySources(context),
    packageFilter
  });
}
function defaultLogDeprecation({
  methodName,
  deprecation
}) {
  logDeprecation(`${methodName}() is deprecated. ${deprecation.message}`);
}
function defaultLogStabilityNotice({
  methodName,
  stability
}) {
  if (stability === "stable")
    return;
  logStabilityNotice(`${methodName}() is marked ${stability}.`);
}
var CORE_OPTIONS_ID = "kitcore/coreOptions";
var coreOptionsPluginRef = declareOptionalProperty({ id: CORE_OPTIONS_ID });
var dangerousContextPlugin = {
  pluginType: "property",
  name: "context",
  namespace: "kitcore",
  id: "kitcore/context",
  imports: [],
  importBindings: [],
  privileged: true
};
var getRegistryPlugin = defineMethod({
  name: "getRegistry",
  namespace: "kitcore",
  imports: [dangerousContextPlugin],
  inputSchema: object({ package: string2().optional() }).optional(),
  run: ({ imports, input }) => getCachedRegistry(imports.context, input?.package)
});
var isolated = /* @__PURE__ */ new WeakSet;
function isolate(observer) {
  if (!observer)
    return;
  if (isolated.has(observer))
    return observer;
  const wrapped = (ctx) => {
    try {
      observer(ctx);
    } catch (error) {
      console.error("[core] A method-lifecycle observer threw and was ignored. Observers are fire-and-forget and must not throw.", error);
    }
  };
  isolated.add(wrapped);
  return wrapped;
}
function composeVoid(existing, added) {
  const wrappedExisting = isolate(existing);
  const wrappedAdded = isolate(added);
  if (!wrappedExisting)
    return wrappedAdded;
  if (!wrappedAdded)
    return wrappedExisting;
  const composed = (ctx) => {
    wrappedExisting(ctx);
    wrappedAdded(ctx);
  };
  isolated.add(composed);
  return composed;
}
function composeAnnotators(existing, added) {
  if (!existing)
    return added;
  if (!added)
    return existing;
  return (ctx) => ({ ...existing(ctx), ...added(ctx) });
}
function buildHooks(existing, added) {
  const result = {};
  const start2 = composeVoid(existing.onMethodStart, added.onMethodStart);
  if (start2)
    result.onMethodStart = start2;
  const end = composeVoid(existing.onMethodEnd, added.onMethodEnd);
  if (end)
    result.onMethodEnd = end;
  const annotator = composeAnnotators(existing.annotator, added.annotator);
  if (annotator)
    result.annotator = annotator;
  return result;
}
var RESERVED_ROOT_KEYS = /* @__PURE__ */ new Set(["context"]);
function assertNotReservedKeys({
  keys,
  caller
}) {
  for (const key of keys) {
    if (!RESERVED_ROOT_KEYS.has(key))
      continue;
    throw new Error(`${caller}: plugin attempted to register reserved root key "${key}". The framework writes this key itself, so the plugin's own value would never be reachable. Rename it.`);
  }
}
var CORE_ERROR_SYMBOL = Symbol.for("kitcore.error");
var CoreErrorCode = {
  Validation: "VALIDATION_ERROR",
  Unknown: "UNKNOWN_ERROR",
  NoSdkContext: "NO_SDK_CONTEXT_ERROR"
};
var CoreError = class extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "CoreError";
    if (options.statusCode !== undefined)
      this.statusCode = options.statusCode;
    if (options.errors !== undefined)
      this.errors = options.errors;
    if (options.cause !== undefined)
      this.cause = options.cause;
    if (options.response !== undefined)
      this.response = options.response;
    Object.setPrototypeOf(this, new.target.prototype);
  }
};
function createCoreError(options, adaptError) {
  const error = adaptError?.(options) ?? new CoreError(options.message, { cause: options.cause });
  Object.defineProperty(error, CORE_ERROR_SYMBOL, {
    value: true,
    enumerable: false,
    configurable: true,
    writable: false
  });
  Object.defineProperty(error, "coreCode", {
    value: options.code,
    enumerable: false,
    configurable: true,
    writable: false
  });
  return error;
}
function isCoreError(value) {
  return Boolean(value && typeof value === "object" && value[CORE_ERROR_SYMBOL] === true);
}
var CURSOR_VERSION = 1;
var MAX_OFFSET_PAGES = 100;
function assertOffsetIsReachable(pagesSpent, offset) {
  if (pagesSpent <= MAX_OFFSET_PAGES)
    return;
  throw createCoreError({
    code: CoreErrorCode.Validation,
    message: `A cursor asked to skip ${offset} records, and ${MAX_OFFSET_PAGES} pages were not enough to reach that position. The cursor is stale, or it was not produced by this client. Start the list again.`
  });
}
var CURSOR_SOURCE = {
  API: "api",
  SDK: "sdk",
  CONCAT: "concat"
};
function encodeBase64(str) {
  return btoa(Array.from(new TextEncoder().encode(str), (b) => String.fromCharCode(b)).join(""));
}
function decodeBase64(str) {
  return new TextDecoder().decode(Uint8Array.from(atob(str), (c) => c.charCodeAt(0)));
}
function encodeApiCursor(cursor) {
  const envelope = {
    v: CURSOR_VERSION,
    source: CURSOR_SOURCE.API,
    cursor
  };
  return encodeBase64(JSON.stringify(envelope));
}
function encodeSdkCursor(offset, cursor) {
  const envelope = {
    v: CURSOR_VERSION,
    source: CURSOR_SOURCE.SDK,
    cursor,
    offset
  };
  return encodeBase64(JSON.stringify(envelope));
}
function decodeIncomingCursor(incoming) {
  if (!incoming) {
    return { offset: 0, cursor: undefined };
  }
  try {
    const decoded = decodeBase64(incoming);
    const envelope = JSON.parse(decoded);
    if (envelope.v !== CURSOR_VERSION) {
      return { offset: 0, cursor: incoming };
    }
    if (envelope.source === CURSOR_SOURCE.SDK) {
      const { offset } = envelope;
      return {
        offset: Number.isSafeInteger(offset) && offset > 0 ? offset : 0,
        cursor: envelope.cursor
      };
    }
    if (envelope.source === CURSOR_SOURCE.API) {
      return { offset: 0, cursor: envelope.cursor };
    }
    return { offset: 0, cursor: incoming };
  } catch {
    return { offset: 0, cursor: incoming };
  }
}
function resolveWalkOptions(pageOptions) {
  const { offset: cursorOffset, cursor: initialCursor } = decodeIncomingCursor(pageOptions?.cursor);
  const requestedMaxItems = pageOptions?.maxItems;
  return {
    cursorOffset,
    initialCursor,
    options: {
      ...pageOptions || {},
      cursor: initialCursor,
      maxItems: requestedMaxItems !== undefined && cursorOffset > 0 ? requestedMaxItems + cursorOffset : requestedMaxItems
    }
  };
}
async function* paginateMaxItemsWithUnencodedCursor(pageFunction, pageOptions) {
  let cursor = pageOptions?.cursor;
  let totalItemsYielded = 0;
  const maxItems = pageOptions?.maxItems;
  const pageSize = pageOptions?.pageSize;
  do {
    const options = {
      ...pageOptions || {},
      cursor,
      pageSize: maxItems !== undefined && pageSize !== undefined ? Math.min(pageSize, maxItems) : pageSize
    };
    const page = await pageFunction(options);
    if (maxItems !== undefined) {
      const remainingItems = maxItems - totalItemsYielded;
      if (page.data.length >= remainingItems) {
        yield {
          ...page,
          data: page.data.slice(0, remainingItems),
          nextCursor: undefined
        };
        break;
      }
    }
    yield page;
    totalItemsYielded += page.data.length;
    cursor = page.nextCursor;
  } while (cursor);
}
async function* paginateMaxItems(pageFunction, pageOptions) {
  const { cursorOffset, options } = resolveWalkOptions(pageOptions);
  let offsetDebt = cursorOffset;
  let pagesSpentOnOffset = 0;
  for await (const page of paginateMaxItemsWithUnencodedCursor(pageFunction, options)) {
    let outgoingPage = page;
    if (offsetDebt) {
      pagesSpentOnOffset += 1;
      assertOffsetIsReachable(pagesSpentOnOffset, cursorOffset);
      const paid = Math.min(offsetDebt, page.data.length);
      offsetDebt -= paid;
      outgoingPage = { ...page, data: page.data.slice(paid) };
      if (outgoingPage.data.length === 0 && outgoingPage.nextCursor) {
        continue;
      }
    }
    yield {
      ...outgoingPage,
      nextCursor: outgoingPage.nextCursor ? encodeApiCursor(outgoingPage.nextCursor) : undefined
    };
  }
}
function mergeBufferedPage({
  page,
  bufferedPages
}) {
  const sources = [...bufferedPages, page].filter((source) => source.data.length);
  if (sources.length === 0)
    return page;
  const id = sources[0].meta?.id;
  const meta = { ...page.meta };
  if (id !== undefined && sources.every((source) => source.meta?.id === id)) {
    meta.id = id;
  } else {
    delete meta.id;
  }
  const merged = { ...page };
  if (Object.keys(meta).length)
    merged.meta = meta;
  else
    delete merged.meta;
  return merged;
}
async function* paginateBuffered(pageFunction, pageOptions) {
  const pageSize = pageOptions?.pageSize;
  if (!pageSize) {
    yield* paginateMaxItems(pageFunction, pageOptions);
    return;
  }
  const { cursorOffset, initialCursor, options } = resolveWalkOptions(pageOptions);
  let bufferedPages = [];
  let offsetDebt = cursorOffset;
  let pagesSpentOnOffset = 0;
  let rawCursor = initialCursor;
  for await (let page of paginateMaxItemsWithUnencodedCursor(pageFunction, options)) {
    const nextRawCursor = page.nextCursor;
    let rawPageOffset = 0;
    if (offsetDebt) {
      pagesSpentOnOffset += 1;
      assertOffsetIsReachable(pagesSpentOnOffset, cursorOffset);
      rawPageOffset = Math.min(offsetDebt, page.data.length);
      offsetDebt -= rawPageOffset;
      page = {
        ...page,
        data: page.data.slice(rawPageOffset)
      };
    }
    const bufferedLength = bufferedPages.reduce((acc, p) => acc + p.data.length, 0);
    if (bufferedLength + page.data.length < pageSize) {
      bufferedPages.push(page);
      rawCursor = nextRawCursor;
      continue;
    }
    const bufferedItems = bufferedPages.map((p) => p.data).flat();
    const allItems = [...bufferedItems, ...page.data];
    const pageItems = allItems.slice(0, pageSize);
    const remainingItems = allItems.slice(pageItems.length);
    const mergedPage = mergeBufferedPage({ page, bufferedPages });
    if (remainingItems.length === 0) {
      yield {
        ...mergedPage,
        data: pageItems,
        nextCursor: nextRawCursor ? encodeApiCursor(nextRawCursor) : undefined
      };
      bufferedPages = [];
      rawCursor = nextRawCursor;
      continue;
    }
    let pending = allItems;
    while (pending.length > pageSize) {
      const chunkPage = pending === allItems ? mergedPage : page;
      const chunkItems = pending.slice(0, pageSize);
      pending = pending.slice(pageSize);
      yield {
        ...chunkPage,
        data: chunkItems,
        nextCursor: encodeSdkCursor(rawPageOffset + page.data.length - pending.length, rawCursor)
      };
    }
    bufferedPages = [
      {
        ...page,
        data: pending
      }
    ];
    rawCursor = nextRawCursor;
  }
  if (bufferedPages.length > 0) {
    const lastBufferedPage = bufferedPages.slice(-1)[0];
    const bufferedItems = bufferedPages.map((p) => p.data).flat();
    yield {
      ...mergeBufferedPage({
        page: lastBufferedPage,
        bufferedPages: bufferedPages.slice(0, -1)
      }),
      data: bufferedItems
    };
  }
}
var paginate = paginateBuffered;
function encodeConcatCursor(index, cursor) {
  const envelope = {
    v: CURSOR_VERSION,
    source: CURSOR_SOURCE.CONCAT,
    index,
    cursor
  };
  return encodeBase64(JSON.stringify(envelope));
}
function decodeConcatCursor(incoming) {
  if (!incoming) {
    return { index: 0, cursor: undefined };
  }
  try {
    const envelope = JSON.parse(decodeBase64(incoming));
    if (envelope.v === CURSOR_VERSION && envelope.source === CURSOR_SOURCE.CONCAT && typeof envelope.index === "number") {
      return { index: envelope.index, cursor: envelope.cursor };
    }
  } catch {}
  return { index: 0, cursor: incoming };
}
async function concatLists({
  sources,
  pageSize = 100,
  cursor
}) {
  if (sources.length === 0) {
    return { data: [] };
  }
  const pageFunction = async (options) => {
    let { index, cursor: listCursor } = decodeConcatCursor(options.cursor);
    while (index < sources.length) {
      const page = await sources[index]({ cursor: listCursor });
      const hasMoreInList = page.nextCursor != null;
      if (page.data.length === 0 && !hasMoreInList) {
        index++;
        listCursor = undefined;
        continue;
      }
      return {
        data: page.data,
        nextCursor: hasMoreInList ? encodeConcatCursor(index, page.nextCursor) : index < sources.length - 1 ? encodeConcatCursor(index + 1, undefined) : undefined
      };
    }
    return { data: [] };
  };
  const result = await paginateBuffered(pageFunction, {
    pageSize,
    cursor
  }).next();
  return result.done ? { data: [] } : result.value;
}
function isPromiseLike(value) {
  return value !== null && typeof value === "object" && typeof value.then === "function";
}
var parseOrThrow = (schema, input, { adaptError } = {}) => {
  const result = schema.safeParse(input);
  if (!result.success) {
    const errorMessages = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "input";
      return `${path}: ${issue.message}`;
    });
    throw createCoreError({
      code: CoreErrorCode.Validation,
      message: `Validation failed:
  ${errorMessages.join(`
  `)}`,
      details: {
        zodErrors: result.error.issues,
        input
      }
    }, adaptError);
  }
  return result.data;
};
function createValidator(schema, { adaptError } = {}) {
  return function validateFn(input) {
    return parseOrThrow(schema, input, { adaptError });
  };
}
var validateOptions = (schema, options, { adaptError } = {}) => parseOrThrow(schema, options, { adaptError });
var CallFrameworkOptionsSchema = object({
  cursor: string2().optional(),
  pageSize: number2().int().min(1).optional(),
  maxItems: number2().int().min(0).optional(),
  skipOutputDataValidation: boolean2().optional()
});
var ITEM_FRAMEWORK_OPTIONS = {
  claims: ["skipOutputDataValidation"],
  injects: []
};
var LIST_FRAMEWORK_OPTIONS = {
  claims: ["cursor", "pageSize", "maxItems", "skipOutputDataValidation"],
  injects: ["cursor", "pageSize"]
};
var NO_FRAMEWORK_OPTIONS = {
  claims: [],
  injects: []
};
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function strictlyRefused(error, claims) {
  const refused = /* @__PURE__ */ new Set;
  for (const issue of error.issues) {
    if (issue.code !== "unrecognized_keys" || issue.path.length > 0)
      continue;
    for (const key of issue.keys) {
      if (claims.includes(key))
        refused.add(key);
    }
  }
  return [...refused];
}
function withoutKeys(options, keys) {
  const next = {};
  for (const [key, value] of Object.entries(options)) {
    if (!keys.includes(key))
      next[key] = value;
  }
  return next;
}
function parseCallOptions(options, {
  schema,
  policy = NO_FRAMEWORK_OPTIONS,
  adaptError
} = {}) {
  const claims = policy.claims;
  const call = isRecord(options) ? options : undefined;
  let framework = {};
  if (call && claims.length > 0) {
    const present = {};
    for (const key of claims) {
      if (key in call)
        present[key] = call[key];
    }
    framework = parseOrThrow2(CallFrameworkOptionsSchema, present, adaptError);
  }
  if (!schema)
    return { framework, domain: options, supplied: /* @__PURE__ */ new Set };
  const first = schema.safeParse(options);
  if (first.success) {
    return { framework, domain: first.data, supplied: /* @__PURE__ */ new Set };
  }
  const refused = call ? strictlyRefused(first.error, claims) : [];
  if (refused.length === 0)
    throw toCoreError(first.error, options, adaptError);
  const retry = schema.safeParse(withoutKeys(call, refused));
  if (!retry.success) {
    throw toCoreError(retry.error, options, adaptError);
  }
  return { framework, domain: retry.data, supplied: new Set(refused) };
}
function mergeCallOptions({
  framework,
  domain
}) {
  const claimed = Object.entries(framework);
  if (!isRecord(domain) || claimed.length === 0)
    return domain;
  return { ...domain, ...Object.fromEntries(claimed) };
}
function withheldFromRun(policy) {
  return new Set(policy.claims.filter((key) => !policy.injects.includes(key)));
}
function stripFrameworkOnlyOptions(options, withheld) {
  if (withheld.size === 0 || !isRecord(options))
    return options;
  const entries = Object.entries(options);
  if (!entries.some(([key]) => withheld.has(key)))
    return options;
  return Object.fromEntries(entries.filter(([key]) => !withheld.has(key)));
}
function parseOrThrow2(schema, input, adaptError) {
  const result = schema.safeParse(input);
  if (result.success)
    return result.data;
  throw toCoreError(result.error, input, adaptError);
}
function toCoreError(error, input, adaptError) {
  const messages = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "input";
    return `${path}: ${issue.message}`;
  });
  return createCoreError({
    code: CoreErrorCode.Validation,
    message: `Validation failed:
  ${messages.join(`
  `)}`,
    details: { zodErrors: error.issues, input }
  }, adaptError);
}
function createAsyncContext() {
  let store = null;
  try {
    store = new AsyncLocalStorage;
  } catch {
    store = null;
  }
  return {
    available: store !== null,
    run(value, fn) {
      return store ? store.run(value, fn) : fn();
    },
    get() {
      return store?.getStore();
    }
  };
}
var scope = createAsyncContext();
function getCurrentScope() {
  return scope.get();
}
function getCurrentDepth() {
  return getCurrentScope()?.depth ?? 0;
}
var observerReentrancy = 0;
function runIsolatedObserver(fn) {
  observerReentrancy++;
  try {
    fn();
  } catch {} finally {
    observerReentrancy--;
  }
}
function isInsideObserver() {
  return observerReentrancy > 0;
}
function runInMethodScope(fn) {
  if (!scope.available)
    return fn();
  const currentDepth = scope.get()?.depth ?? -1;
  return scope.run({ depth: currentDepth + 1 }, fn);
}
var CALL_CONTEXT_BRAND = Symbol("kitcore.callContext");
function isCallContext(value) {
  return typeof value === "object" && value !== null && value[CALL_CONTEXT_BRAND] === true;
}
function generateCallId() {
  try {
    const webCrypto = globalThis.crypto;
    if (webCrypto?.randomUUID) {
      return webCrypto.randomUUID();
    }
    if (webCrypto?.getRandomValues) {
      const bytes = webCrypto.getRandomValues(new Uint8Array(16));
      const hex = Array.from(bytes, (byte, i) => {
        const value = i === 6 ? byte & 15 | 64 : i === 8 ? byte & 63 | 128 : byte;
        return value.toString(16).padStart(2, "0");
      });
      return [
        hex.slice(0, 4).join(""),
        hex.slice(4, 6).join(""),
        hex.slice(6, 8).join(""),
        hex.slice(8, 10).join(""),
        hex.slice(10, 16).join("")
      ].join("-");
    }
  } catch {}
  return null;
}
function rootCallContext({
  callOrigin = "surface"
} = {}) {
  return {
    callId: generateCallId(),
    depth: 0,
    annotations: {},
    callOrigin,
    [CALL_CONTEXT_BRAND]: true
  };
}
function childCallContext(parent) {
  return {
    callId: parent.callId,
    depth: parent.depth + 1,
    annotations: {},
    callOrigin: parent.callOrigin,
    [CALL_CONTEXT_BRAND]: true
  };
}
function resolveCoreOptions(context) {
  const entry = context.plugins[CORE_OPTIONS_ID];
  if (!entry)
    return;
  return entry.pluginType === "property" && entry.getValue ? entry.getValue() : entry.value;
}
var INTERNAL_CALL = Symbol("kitcore.internalCall");
function resolveCallContext(secondArg) {
  return isCallContext(secondArg) ? secondArg : rootCallContext();
}
var hookAnnotatorReentrancy = 0;
function applyAnnotations({
  context,
  methodName,
  input,
  hookAnnotator,
  methodAnnotator
}) {
  if (hookAnnotator && !isInsideObserver() && context.depth === 0 && context.callOrigin !== "internal" && hookAnnotatorReentrancy === 0) {
    hookAnnotatorReentrancy++;
    try {
      Object.assign(context.annotations, hookAnnotator({ methodName, input }));
    } catch {} finally {
      hookAnnotatorReentrancy--;
    }
  }
  try {
    Object.assign(context.annotations, methodAnnotator?.(input));
  } catch {}
}
function signalDeprecation(context, methodName, getDeprecation) {
  if (isInsideObserver())
    return;
  const deprecation = getDeprecation?.();
  if (!deprecation?.message)
    return;
  const warning = {
    type: "deprecation",
    methodName,
    deprecation
  };
  const handler = resolveCoreOptions(context)?.logDeprecation ?? defaultLogDeprecation;
  runIsolatedObserver(() => handler(warning));
}
function signalStability(context, methodName, getStability) {
  if (isInsideObserver())
    return;
  const stability = getStability?.();
  if (!stability || stability === "stable")
    return;
  const notice = {
    type: "stability",
    methodName,
    stability
  };
  const handler = resolveCoreOptions(context)?.logStabilityNotice ?? defaultLogStabilityNotice;
  runIsolatedObserver(() => handler(notice));
}
function normalizeError(error, adaptError) {
  if (error instanceof Error)
    return error;
  const message = typeof error === "object" && error !== null && "message" in error && typeof error.message === "string" ? error.message : String(error);
  return createCoreError({
    code: CoreErrorCode.Unknown,
    message,
    cause: error
  }, adaptError);
}
function createFunction(coreFn, options) {
  const {
    sdkContext,
    schema,
    name,
    annotator,
    frameworkOptions,
    getDeprecation,
    getStability
  } = options;
  const functionName = name || coreFn.name;
  const namedFunctions = {
    [functionName]: async function(callOptions) {
      const internal = arguments[1];
      const context = resolveCallContext(internal);
      if (!isCallContext(internal) && internal !== INTERNAL_CALL) {
        signalDeprecation(sdkContext, functionName, getDeprecation);
        signalStability(sdkContext, functionName, getStability);
      }
      return runInMethodScope(async () => {
        const startTime = Date.now();
        const normalizedOptions = callOptions ?? {};
        const args = [normalizedOptions];
        const depth = Math.max(context.depth, getCurrentDepth());
        const insideObserver = isInsideObserver();
        const hooks = insideObserver ? undefined : sdkContext.hooks;
        const adaptError = resolveCoreOptions(sdkContext)?.adaptError;
        applyAnnotations({
          context,
          methodName: functionName,
          input: normalizedOptions,
          hookAnnotator: hooks?.annotator,
          methodAnnotator: annotator
        });
        const hookBase = {
          methodName: functionName,
          args,
          isPaginated: false,
          depth,
          callId: context.callId,
          callOrigin: context.callOrigin,
          annotations: context.annotations
        };
        hooks?.onMethodStart?.({ ...hookBase });
        try {
          const parsed = parseCallOptions(normalizedOptions, {
            schema,
            policy: frameworkOptions,
            adaptError
          });
          const result = await coreFn(mergeCallOptions(parsed), context);
          hooks?.onMethodEnd?.({
            ...hookBase,
            durationMs: Date.now() - startTime
          });
          return result;
        } catch (error) {
          const normalizedError = normalizeError(error, adaptError);
          hooks?.onMethodEnd?.({
            ...hookBase,
            durationMs: Date.now() - startTime,
            error: normalizedError
          });
          throw normalizedError;
        }
      });
    }
  };
  return namedFunctions[functionName];
}
function createRawFunction(coreFn, options) {
  const {
    sdkContext,
    name,
    schema,
    positional,
    annotator,
    getDeprecation,
    getStability
  } = options;
  return function(rawInput) {
    const internal = arguments[1];
    const context = resolveCallContext(internal);
    if (!isCallContext(internal) && internal !== INTERNAL_CALL) {
      signalDeprecation(sdkContext, name, getDeprecation);
      signalStability(sdkContext, name, getStability);
    }
    return runInMethodScope(() => {
      const startTime = Date.now();
      const depth = Math.max(context.depth, getCurrentDepth());
      const insideObserver = isInsideObserver();
      const hooks = insideObserver ? undefined : sdkContext.hooks;
      const adaptError = resolveCoreOptions(sdkContext)?.adaptError;
      const input = schema ? rawInput ?? {} : rawInput;
      applyAnnotations({
        context,
        methodName: name,
        input,
        hookAnnotator: hooks?.annotator,
        methodAnnotator: annotator
      });
      const record = input;
      const args = positional ? positional.filter((key) => record?.[key] !== undefined).map((key) => record?.[key]) : [input];
      const hookBase = {
        methodName: name,
        args,
        isPaginated: false,
        depth,
        callId: context.callId,
        callOrigin: context.callOrigin,
        annotations: context.annotations
      };
      hooks?.onMethodStart?.({ ...hookBase });
      const fireEnd = (error) => {
        hooks?.onMethodEnd?.({
          ...hookBase,
          durationMs: Date.now() - startTime,
          ...error ? { error } : {}
        });
      };
      try {
        const parsed = schema ? validateOptions(schema, input, { adaptError }) : input;
        const result = coreFn(parsed, context);
        if (isPromiseLike(result)) {
          return result.then((value) => {
            fireEnd();
            return value;
          }, (error) => {
            fireEnd(error instanceof Error ? error : new Error(String(error)));
            throw error;
          });
        }
        fireEnd();
        return result;
      } catch (error) {
        fireEnd(error instanceof Error ? error : new Error(String(error)));
        throw error;
      }
    });
  };
}
function isPageMeta(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const meta = value;
  if (meta.id !== undefined && typeof meta.id !== "string")
    return false;
  return Object.keys(meta).every((key) => key === "id");
}
function isSdkPage(value) {
  if (typeof value !== "object" || value === null)
    return false;
  const page = value;
  if (!Array.isArray(page.data))
    return false;
  if (page.nextCursor !== undefined && typeof page.nextCursor !== "string") {
    return false;
  }
  if (page.meta !== undefined && !isPageMeta(page.meta))
    return false;
  return Object.keys(page).every((key) => key === "data" || key === "nextCursor" || key === "meta");
}
function createPageFunction(coreFn, {
  sdkContext,
  adaptPage,
  finalizePage
}) {
  const functionName = coreFn.name + "Page";
  const namedFunctions = {
    [functionName]: async function(options, callContext) {
      try {
        const response = await coreFn(options, callContext);
        const page = adaptPage ? adaptPage(response) : response;
        if (!isSdkPage(page)) {
          throw new Error(`${functionName}: paginated result must be exactly { data: TItem[], nextCursor?, meta?: { id?: string } } (produced by the handler or its \`adaptPage\`); got keys [${page && typeof page === "object" ? Object.keys(page).join(", ") : typeof page}]. If the handler returns a raw shape, set \`adaptPage\` to translate it; if \`adaptPage\` already runs, it must return only the canonical page fields.`);
        }
        return finalizePage ? finalizePage(page, options) : page;
      } catch (error) {
        throw normalizeError(error, resolveCoreOptions(sdkContext)?.adaptError);
      }
    }
  };
  return namedFunctions[functionName];
}
function createPaginatedFunction(coreFn, options) {
  const {
    sdkContext,
    schema,
    name,
    defaultPageSize,
    adaptPage,
    annotator,
    finalizePage,
    frameworkOptions,
    getDeprecation,
    getStability
  } = options;
  const pageFunction = createPageFunction(coreFn, {
    sdkContext,
    adaptPage,
    finalizePage
  });
  const functionName = name || coreFn.name;
  const namedFunctions = {
    [functionName]: function(callOptions) {
      const internal = arguments[1];
      const context = resolveCallContext(internal);
      if (!isCallContext(internal) && internal !== INTERNAL_CALL) {
        signalDeprecation(sdkContext, functionName, getDeprecation);
        signalStability(sdkContext, functionName, getStability);
      }
      return runInMethodScope(() => {
        const startTime = Date.now();
        const normalizedOptions = callOptions ?? {};
        const args = [normalizedOptions];
        const depth = Math.max(context.depth, getCurrentDepth());
        const insideObserver = isInsideObserver();
        const hooks = insideObserver ? undefined : sdkContext.hooks;
        const adaptError = resolveCoreOptions(sdkContext)?.adaptError;
        applyAnnotations({
          context,
          methodName: functionName,
          input: normalizedOptions,
          hookAnnotator: hooks?.annotator,
          methodAnnotator: annotator
        });
        const hookBase = {
          methodName: functionName,
          args,
          isPaginated: true,
          depth,
          callId: context.callId,
          callOrigin: context.callOrigin,
          annotations: context.annotations
        };
        hooks?.onMethodStart?.({ ...hookBase });
        try {
          const validatedOptions = mergeCallOptions(parseCallOptions(normalizedOptions, {
            schema,
            policy: frameworkOptions,
            adaptError
          }));
          const pageSize = validatedOptions.pageSize ?? defaultPageSize;
          const optimizedOptions = {
            ...validatedOptions,
            pageSize
          };
          const iterator = paginate((pageOptions) => pageFunction(pageOptions, context), optimizedOptions);
          const firstPagePromise = iterator.next().then((result) => {
            if (result.done) {
              throw new Error("Paginate should always iterate at least once");
            }
            return result.value;
          });
          if (hooks?.onMethodEnd) {
            firstPagePromise.then(() => {
              hooks.onMethodEnd({
                ...hookBase,
                durationMs: Date.now() - startTime
              });
            }, (error) => {
              hooks.onMethodEnd({
                ...hookBase,
                durationMs: Date.now() - startTime,
                error: error instanceof Error ? error : new Error(String(error))
              });
            });
          }
          const pageStream = async function* () {
            yield await firstPagePromise;
            for await (const page of iterator) {
              yield page;
            }
          }();
          return Object.assign(firstPagePromise, {
            [Symbol.asyncIterator]() {
              return pageStream;
            },
            pages: function() {
              return {
                [Symbol.asyncIterator]() {
                  return pageStream;
                }
              };
            },
            items: function() {
              return {
                [Symbol.asyncIterator]: async function* () {
                  for await (const page of pageStream) {
                    for (const item of page.data) {
                      yield item;
                    }
                  }
                }
              };
            }
          });
        } catch (error) {
          const normalizedError = normalizeError(error, adaptError);
          hooks?.onMethodEnd?.({
            ...hookBase,
            durationMs: Date.now() - startTime,
            error: normalizedError
          });
          throw normalizedError;
        }
      });
    }
  };
  return namedFunctions[functionName];
}
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function diffDroppedPaths(raw, parsed, prefix = "") {
  const paths = [];
  walkDroppedPaths(raw, parsed, prefix, paths);
  return paths;
}
function walkDroppedPaths(raw, parsed, prefix, out) {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    const seen = /* @__PURE__ */ new Set;
    const length = Math.min(raw.length, parsed.length);
    for (let index = 0;index < length; index++) {
      const elementPaths = [];
      walkDroppedPaths(raw[index], parsed[index], `${prefix}[]`, elementPaths);
      for (const path of elementPaths) {
        if (seen.has(path))
          continue;
        seen.add(path);
        out.push(path);
      }
    }
    return;
  }
  if (isRecord2(raw) && isRecord2(parsed)) {
    for (const key of Object.keys(raw)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (!(key in parsed)) {
        out.push(path);
        continue;
      }
      walkDroppedPaths(raw[key], parsed[key], path, out);
    }
    return;
  }
}
var SKIP_OUTPUT_DATA_VALIDATION = "skipOutputDataValidation";
function readSkipOutputDataValidation(options) {
  return isRecord2(options) && options[SKIP_OUTPUT_DATA_VALIDATION] === true;
}
function resolveValidatingSchema(policy) {
  if (policy.skipOutputValidation || policy.skippedByCaller)
    return;
  return policy.outputSchema;
}
function shouldReport(policy) {
  return policy.skippedByCaller === true && policy.outputSchema !== undefined && !policy.skipOutputValidation;
}
function parseOutput(schema, value, policy, {
  locator,
  hint,
  callerCanSkip = true
} = {}) {
  const result = schema.safeParse(value);
  if (result.success)
    return result.data;
  const issues = result.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "data";
    return `${path}: ${issue.message}`;
  });
  const subject = policy.methodName ? ` for "${policy.methodName}"` : "";
  const at = locator ? ` at ${locator}` : "";
  throw createCoreError({
    code: CoreErrorCode.Validation,
    message: `Output validation failed${subject}${at}:
  ${issues.join(`
  `)}

` + (hint ? `${hint}

` : "") + `The response does not match the method's \`outputSchema\`. Correct the schema, or set \`skipOutputValidation: true\` on the method to pass the response through unvalidated.` + (callerCanSkip ? ` A caller who cannot change the method can pass \`skipOutputDataValidation: true\` with the input to bypass this one call.` : ``),
    details: { zodErrors: result.error.issues, output: value }
  }, policy.adaptError);
}
function applyItemOutputPolicy(result, policy) {
  const schema = resolveValidatingSchema(policy);
  const report = shouldReport(policy);
  if (!schema && !report)
    return result;
  if (!isRecord2(result) || !("data" in result))
    return result;
  if (!schema) {
    return {
      ...result,
      meta: withOutputValidation(result.meta, { skipped: true })
    };
  }
  const data = parseOutput(schema, result.data, policy);
  const validation = buildValidatedReport({
    policy,
    before: result.data,
    after: data
  });
  const next = { ...result, data };
  if (validation)
    next.meta = withOutputValidation(result.meta, validation);
  return next;
}
function applyRawOutputPolicy(result, policy) {
  const schema = resolveValidatingSchema(policy);
  if (!schema)
    return result;
  const looksLikeEnvelope = isRecord2(result) && "data" in result;
  parseOutput(schema, result, policy, {
    hint: looksLikeEnvelope ? 'This returned a `{ data }` envelope, and with no `output` mode the schema is matched against the WHOLE return. Did you mean `output: "item"` (or `"list"`)?' : undefined,
    callerCanSkip: false
  });
  return result;
}
function withOutputValidation(existing, outputDataValidation) {
  const base = isRecord2(existing) ? existing : {};
  const deprecated = outputDataValidation.skipped === false && outputDataValidation.droppedPaths ? {
    outputValidation: { droppedPaths: outputDataValidation.droppedPaths }
  } : {};
  return { ...base, outputDataValidation, ...deprecated };
}
function buildValidatedReport({
  policy,
  before,
  after
}) {
  const droppedPaths = policy.includeOutputValidationDroppedPaths ? diffDroppedPaths(before, after) : [];
  if (droppedPaths.length === 0)
    return;
  return {
    skipped: false,
    droppedPaths,
    instruction: `Some fields were removed from \`data\` by output validation. To receive the raw, unvalidated result instead, set \`${SKIP_OUTPUT_DATA_VALIDATION}\`.`
  };
}
function applyListOutputPolicy(page, policy) {
  const schema = resolveValidatingSchema(policy);
  const report = shouldReport(policy);
  if (!schema && !report)
    return page;
  if (!schema) {
    return {
      ...page,
      meta: withOutputValidation(page.meta, { skipped: true })
    };
  }
  const data = page.data.map((item, index) => parseOutput(schema, item, policy, { locator: `data[${index}]` }));
  const validation = buildValidatedReport({
    policy,
    before: page.data,
    after: data
  });
  const next = { ...page, data };
  if (validation)
    next.meta = withOutputValidation(page.meta, validation);
  return next;
}
var FRAMEWORK_CONFIGURATION_IDS = /* @__PURE__ */ new Set([
  CORE_OPTIONS_ID
]);
function normalizeOutput(output) {
  if (output === undefined)
    return { type: "raw" };
  if (typeof output === "string")
    return { type: output };
  return output;
}
function getContext(sdk) {
  const context = tryGetContext(sdk);
  if (!context) {
    throw createCoreError({
      code: CoreErrorCode.NoSdkContext,
      message: "getContext: object has no kitcore context. Only an SDK built by createSdk carries one."
    });
  }
  return context;
}
function tryGetContext(sdk) {
  if (typeof sdk !== "object" && typeof sdk !== "function" || sdk === null) {
    return;
  }
  return sdk[CONTEXT];
}
function assertDynamicMemberRoot(entry) {
  if (!entry.dynamicMembers?.length)
    return;
  const value = entry.getValue ? entry.getValue() : entry.value;
  if (typeof value === "object" && value !== null)
    return;
  throw new Error(`Property "${entry.name}" declares dynamicMembers, so its value must be an object when the SDK is built; got ${value === null ? "null" : typeof value}. Build the root in \`setup\` and return it from \`get\`, so members like "${entry.dynamicMembers[0].name}" are reportable from the first registry read.`);
}
function isResolverRef(value) {
  return "ref" in value;
}
function nestedResolvers(resolver) {
  const out = [];
  if (resolver.type === "object") {
    for (const field of Object.values(resolver.properties ?? {})) {
      if (!isResolverRef(field.resolver))
        out.push(field.resolver);
    }
    const ak = resolver.additionalKeys;
    if (ak) {
      if (!isResolverRef(ak.values))
        out.push(ak.values);
      if (ak.keys && !isResolverRef(ak.keys))
        out.push(ak.keys);
    }
    out.push(...Object.values(resolver.definitions ?? {}));
  } else if (resolver.type === "array") {
    if (!isResolverRef(resolver.items))
      out.push(resolver.items);
    out.push(...Object.values(resolver.definitions ?? {}));
  }
  return out;
}
function resolverImportEdges(resolver) {
  const out = [...resolver.imports];
  for (const child of nestedResolvers(resolver)) {
    out.push(...resolverImportEdges(child));
  }
  return out;
}
function methodAttachmentEdges(plugin) {
  const out = [];
  if (plugin.resolvers) {
    for (const resolver of Object.values(plugin.resolvers)) {
      out.push(...resolverImportEdges(resolver));
    }
  }
  if (plugin.formatter)
    out.push(...plugin.formatter.imports);
  return out;
}
function edgesOf(plugin) {
  if (plugin.pluginType === "aggregate") {
    return [...Object.values(plugin.exports), ...plugin.imports];
  }
  if (plugin.pluginType === "method") {
    return [...plugin.imports, ...methodAttachmentEdges(plugin)];
  }
  return plugin.imports;
}
function sameIdError({
  plugin,
  existing
}) {
  const fix = isDefault(existing) ? `The plugin in place is the declareDefault provider for this id, and its dependents already ran setup against it. Register the explicit provider in the graph you pass to createSdk, where it preempts the default.` : plugin.pluginType === "method-override" ? `An override's id comes from the method it patches, so put one of them under its own namespace, or merge both patches into a single override.` : `Ids are the identity in this graph: give it its own id, or rebuild with createSdk to replace the original.`;
  return new Error(`addPlugin: "${plugin.id}" is already applied by a different plugin. The add would leave the first one in place and contribute nothing, so it is refused. ${fix}`);
}
function isDefault(plugin) {
  return (plugin.pluginType === "method" || plugin.pluginType === "property") && plugin.defaultSource !== undefined;
}
function topoOrder(descriptors) {
  const order = [];
  const visited = /* @__PURE__ */ new Set;
  const visit = (id) => {
    if (visited.has(id))
      return;
    visited.add(id);
    const descriptor = descriptors.get(id);
    if (descriptor)
      for (const edge of edgesOf(descriptor))
        visit(edge.id);
    order.push(id);
  };
  for (const id of descriptors.keys())
    visit(id);
  return order;
}
function collectPlugins({
  root,
  caller,
  applied,
  configuration
}) {
  const rank = (plugin) => isStandIn(plugin) ? 0 : isDefault(plugin) ? 1 : 2;
  const allNodes = [];
  const seen = /* @__PURE__ */ new Set;
  const collect = (plugin) => {
    assertKnownPluginType({ plugin, where: caller });
    const existing = applied[plugin.id];
    if (existing) {
      if (existing.descriptor !== plugin && rank(plugin) === 2) {
        throw sameIdError({ plugin, existing: existing.descriptor });
      }
      return;
    }
    if (seen.has(plugin))
      return;
    seen.add(plugin);
    allNodes.push(plugin);
    for (const edge of edgesOf(plugin))
      collect(edge);
  };
  collect(root);
  const childrenOf = /* @__PURE__ */ new Map;
  const candidatesById = /* @__PURE__ */ new Map;
  for (const node of allNodes) {
    childrenOf.set(node, edgesOf(node).filter((edge) => seen.has(edge)));
    const candidates = candidatesById.get(node.id);
    if (candidates)
      candidates.push(node);
    else
      candidatesById.set(node.id, [node]);
  }
  const live = new Set(allNodes);
  for (;; ) {
    const reachable = /* @__PURE__ */ new Set;
    if (live.has(root))
      reachable.add(root);
    const queue = reachable.has(root) ? [root] : [];
    while (queue.length) {
      const node = queue.pop();
      for (const child of childrenOf.get(node) ?? []) {
        if (reachable.has(child))
          continue;
        reachable.add(child);
        if (live.has(child))
          queue.push(child);
      }
    }
    let changed = false;
    for (const node of live) {
      if (!reachable.has(node)) {
        live.delete(node);
        changed = true;
      }
    }
    for (const candidates of candidatesById.values()) {
      let maxRank = -1;
      for (const candidate of candidates) {
        if (live.has(candidate))
          maxRank = Math.max(maxRank, rank(candidate));
      }
      if (maxRank < 0)
        continue;
      for (const candidate of candidates) {
        if (live.has(candidate) && rank(candidate) < maxRank) {
          live.delete(candidate);
          changed = true;
        }
      }
    }
    if (!changed)
      break;
  }
  const byId = /* @__PURE__ */ new Map;
  const conflictedDefaults = /* @__PURE__ */ new Set;
  const isOptional = (plugin) => ("optional" in plugin) && plugin.optional === true;
  for (const [id, candidates] of candidatesById) {
    const liveCandidates = candidates.filter((candidate) => live.has(candidate));
    const winner = liveCandidates.find((candidate) => !isOptional(candidate)) ?? liveCandidates[0];
    if (!winner)
      continue;
    if (liveCandidates.length > 1) {
      const winnerRank = rank(winner);
      if (winnerRank === 2) {
        throw new Error(`${caller}: duplicate plugin id "${id}". Two different plugins registered under the same id.`);
      }
      if (winnerRank === 1) {
        const sources = new Set(liveCandidates.map((candidate) => candidate.defaultSource));
        if (sources.size > 1)
          conflictedDefaults.add(id);
      }
    }
    byId.set(id, winner);
  }
  if (configuration) {
    for (const [id, value] of Object.entries(configuration)) {
      const existing = byId.get(id);
      if (!existing) {
        if (FRAMEWORK_CONFIGURATION_IDS.has(id)) {
          const { name, namespace } = parseId(id);
          byId.set(id, {
            pluginType: "property",
            name,
            namespace,
            id,
            imports: [],
            importBindings: [],
            value
          });
          continue;
        }
        throw new Error(`createSdk: configuration id "${id}" matches no plugin in the graph. An injected value must satisfy a property stand-in reachable from the root.`);
      }
      if (existing.pluginType !== "property") {
        throw new Error(`createSdk: configuration id "${id}" resolves to a "${existing.pluginType}" plugin; only property values can be injected.`);
      }
      if (!isStandIn(existing)) {
        throw new Error(`createSdk: configuration id "${id}" collides with a registered provider. A property is either injected or provided by a plugin, not both.`);
      }
      byId.set(id, {
        pluginType: "property",
        name: existing.name,
        namespace: existing.namespace,
        id,
        imports: [],
        importBindings: [],
        value
      });
    }
  }
  for (const [id, plugin] of byId) {
    if (isStandIn(plugin)) {
      if ("optional" in plugin && plugin.optional)
        continue;
      throw new Error(`${caller}: missing dependency "${id}". A plugin depends on it (via a stand-in) but no implementation was registered.`);
    }
  }
  for (const id of conflictedDefaults) {
    const winner = byId.get(id);
    if (winner && isDefault(winner)) {
      throw new Error(`${caller}: conflicting defaults for "${id}". Two different plugins were declared as defaults for the same id and nothing else provides it. Register an explicit (non-default) plugin for this id to choose the winner, or give the implementations distinct ids if they are meant to coexist.`);
    }
  }
  return byId;
}
function bindValue({
  target,
  key,
  entry,
  bindMode = "surface",
  ctx,
  frameworkOrigin = false
}) {
  if (entry.pluginType === "property" && entry.getValue) {
    const getValue = entry.getValue;
    Object.defineProperty(target, key, {
      get: ctx ? () => getValue(ctx) : getValue,
      enumerable: true,
      configurable: true
    });
  } else {
    const value = bindMode === "internal" && entry.pluginType === "method" ? entry.bindInternal({ ctx, frameworkOrigin }) : entry.value;
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  }
}
function buildSurface(context, ...maps) {
  const sdk = {};
  for (const map of maps) {
    Object.defineProperties(sdk, Object.getOwnPropertyDescriptors(map));
  }
  sdk.context = context;
  sdk[CONTEXT] = context;
  return sdk;
}
function buildImports({
  plugins,
  importBindings,
  ctx,
  frameworkOrigin = false
}) {
  const imports = {};
  for (const { binding, id, optional } of importBindings) {
    const entry = plugins[id];
    if (!entry && optional) {
      Object.defineProperty(imports, binding, {
        value: undefined,
        writable: true,
        enumerable: true,
        configurable: true
      });
      continue;
    }
    if (!entry) {
      throw new Error(`buildImports: no materialized plugin for "${id}", bound as "${binding}". If this surfaced from a \`dispose\`, the SDK it ran against was rolled back, so release before the first \`await\`.`);
    }
    bindValue({
      target: imports,
      key: binding,
      entry: valueEntryOf(entry, id),
      bindMode: "internal",
      ctx,
      frameworkOrigin
    });
  }
  return imports;
}
function bindInternalTwin({
  ctx,
  frameworkOrigin,
  withContext,
  internalValue
}) {
  if (ctx) {
    return (...args) => withContext(childCallContext(ctx))(...args);
  }
  if (frameworkOrigin) {
    return (...args) => withContext(rootCallContext({ callOrigin: "internal" }))(...args);
  }
  return internalValue;
}
function recordExportSurface(context, exports) {
  for (const [binding, child] of Object.entries(exports)) {
    context.surface[binding] = child.id;
  }
}
function materialize(descriptors, context) {
  const states = /* @__PURE__ */ new Map;
  buildLeafEntries(descriptors, context, states);
  runSetup(descriptors, context, states);
  bindAttachments(descriptors, context);
  resolveAggregates(descriptors, context);
  assembleMiddleware(descriptors, context, states);
  assembleHooks(descriptors, context, states);
  applyMethodOverrides(descriptors, context);
  return context.plugins;
}
function applyMethodOverride(context, override) {
  const entry = context.plugins[override.target];
  if (!entry) {
    throw new Error(`defineOverride: no method "${override.target}" to override. Include the target method in the SDK build.`);
  }
  if (entry.pluginType !== "method") {
    throw new Error(`defineOverride: "${override.target}" is a ${entry.pluginType}, not a method; only methods can be overridden.`);
  }
  Object.assign(entry, override.patch);
}
function applyMethodOverrides(descriptors, context) {
  for (const descriptor of descriptors.values()) {
    if (descriptor.pluginType !== "method-override")
      continue;
    applyMethodOverride(context, descriptor);
    context.plugins[descriptor.id] = overrideEntry(descriptor);
  }
}
function overrideEntry(descriptor) {
  return { pluginType: "method-override", name: descriptor.name, descriptor };
}
function bindResolver(resolver, plugins) {
  switch (resolver.type) {
    case "static":
      return {
        type: "static",
        requireParameters: resolver.requireParameters,
        inputType: resolver.inputType,
        placeholder: resolver.placeholder
      };
    case "constant":
      return {
        type: "constant",
        value: resolver.value,
        requireParameters: resolver.requireParameters
      };
    case "info":
      return { type: "info", text: resolver.text };
    case "object": {
      const imports = buildImports({
        plugins,
        importBindings: resolver.importBindings,
        frameworkOrigin: true
      });
      const bound = {
        type: "object",
        requireParameters: resolver.requireParameters
      };
      if (resolver.properties)
        bound.properties = bindFields(resolver.properties, plugins);
      if (resolver.definitions)
        bound.definitions = bindDefinitions(resolver.definitions, plugins);
      const { getProperties } = resolver;
      if (getProperties)
        bound.getProperties = ({ input }) => getProperties({ imports, input });
      if (resolver.additionalKeys) {
        const ak = resolver.additionalKeys;
        const boundAk = {
          values: isResolverRef(ak.values) ? ak.values : bindResolver(ak.values, plugins),
          minEntries: ak.minEntries,
          maxEntries: ak.maxEntries,
          keyValueType: ak.keyValueType,
          valueValueType: ak.valueValueType
        };
        if (ak.keys)
          boundAk.keys = isResolverRef(ak.keys) ? ak.keys : bindResolver(ak.keys, plugins);
        bound.additionalKeys = boundAk;
      }
      return bound;
    }
    case "array": {
      const bound = {
        type: "array",
        requireParameters: resolver.requireParameters,
        minItems: resolver.minItems,
        maxItems: resolver.maxItems,
        itemValueType: resolver.itemValueType,
        items: isResolverRef(resolver.items) ? resolver.items : bindResolver(resolver.items, plugins)
      };
      if (resolver.definitions)
        bound.definitions = bindDefinitions(resolver.definitions, plugins);
      return bound;
    }
    case "dynamic": {
      const imports = buildImports({
        plugins,
        importBindings: resolver.importBindings,
        frameworkOrigin: true
      });
      const {
        getContext: getResolverContext,
        listItems,
        validate,
        tryResolveWithoutPrompt,
        tryResolveFromSearch
      } = resolver;
      const bound = {
        type: "dynamic",
        requireParameters: resolver.requireParameters,
        inputType: resolver.inputType,
        placeholder: resolver.placeholder,
        prompt: resolver.prompt,
        listItems: ({ input, context, search, cursor }) => listItems({ imports, input, context, search, cursor })
      };
      if (getResolverContext)
        bound.getContext = ({ input }) => getResolverContext({ imports, input });
      if (validate) {
        bound.validate = ({ value, input, context }) => validate({ imports, value, input, context });
      }
      if (tryResolveWithoutPrompt) {
        bound.tryResolveWithoutPrompt = ({ input }) => tryResolveWithoutPrompt({ imports, input });
      }
      if (tryResolveFromSearch) {
        bound.tryResolveFromSearch = ({ input, search }) => tryResolveFromSearch({ imports, input, search });
      }
      return bound;
    }
    default: {
      const unhandled = resolver;
      throw new Error(`unhandled resolver kind: ${unhandled.type}`);
    }
  }
}
function bindFields(fields, plugins) {
  const out = {};
  for (const [key, field] of Object.entries(fields)) {
    out[key] = {
      ...field,
      resolver: isResolverRef(field.resolver) ? field.resolver : bindResolver(field.resolver, plugins)
    };
  }
  return out;
}
function bindDefinitions(definitions, plugins) {
  const out = {};
  for (const [key, def] of Object.entries(definitions)) {
    out[key] = bindResolver(def, plugins);
  }
  return out;
}
function bindFormatter(formatter, plugins) {
  const imports = buildImports({
    plugins,
    importBindings: formatter.importBindings,
    frameworkOrigin: true
  });
  const bound = { format: formatter.format };
  const { getContext: getFormatterContext } = formatter;
  if (getFormatterContext)
    bound.getContext = ({ items, input, context }) => getFormatterContext({ imports, items, input, context });
  return bound;
}
function bindAttachments(descriptors, context) {
  const plugins = context.plugins;
  for (const [id, descriptor] of descriptors) {
    if (descriptor.pluginType !== "method")
      continue;
    const entry = plugins[id];
    if (!entry || entry.pluginType !== "method")
      continue;
    if (descriptor.resolvers) {
      const bound = {};
      for (const [param, resolver] of Object.entries(descriptor.resolvers)) {
        bound[param] = bindResolver(resolver, plugins);
      }
      entry.resolvers = bound;
    }
    if (descriptor.formatter) {
      entry.formatter = bindFormatter(descriptor.formatter, plugins);
    }
  }
}
function buildLeafEntries(descriptors, context, states) {
  const plugins = context.plugins;
  for (const [id, descriptor] of descriptors) {
    if (descriptor.pluginType === "property") {
      if (!isStandIn(descriptor)) {
        plugins[id] = buildPropertyEntry(descriptor, id, context, states);
      }
      continue;
    }
    if (descriptor.pluginType !== "method")
      continue;
    if (isStandIn(descriptor))
      continue;
    const out = normalizeOutput(descriptor.output);
    const entry = {
      pluginType: "method",
      name: descriptor.name,
      descriptor,
      chain: [],
      ...pickDefined(descriptor, METHOD_META_KEYS),
      inputSchema: descriptor.inputSchema,
      skipInputValidation: descriptor.skipInputValidation,
      outputSchema: descriptor.outputSchema,
      output: out,
      value: () => {
        return;
      },
      internalValue: () => {
        return;
      },
      bindInternal: () => () => {
        return;
      }
    };
    if (entry.type === undefined && out.type !== "raw")
      entry.type = out.type;
    const callRun = (input, ctx) => {
      const callContext = ctx ?? rootCallContext();
      return descriptor.run({
        imports: buildImports({
          plugins,
          importBindings: descriptor.importBindings,
          ctx: callContext
        }),
        state: states.get(id),
        input,
        callContext,
        annotate: (metadata) => {
          Object.assign(callContext.annotations, metadata);
        }
      });
    };
    const fold = (coreFn) => (input, ctx) => {
      let next = (i) => coreFn(i, ctx);
      for (const wrap of entry.chain) {
        const inner = next;
        next = (i) => wrap.run({
          imports: buildImports({
            plugins,
            importBindings: wrap.owner.importBindings,
            ctx
          }),
          next: inner,
          input: i,
          state: undefined
        });
      }
      return next(input);
    };
    const methodAnnotator = descriptor.annotator;
    const boundAnnotator = methodAnnotator ? (input) => methodAnnotator({ input }) : undefined;
    const outputPolicy = (callOptions) => {
      const core = resolveCoreOptions(context);
      return {
        outputSchema: descriptor.outputSchema,
        skipOutputValidation: descriptor.skipOutputValidation,
        skippedByCaller: readSkipOutputDataValidation(callOptions),
        includeOutputValidationDroppedPaths: core?.includeOutputValidationDroppedPaths,
        methodName: descriptor.name,
        adaptError: core?.adaptError
      };
    };
    const frameworkOptions = out.type === "list" ? LIST_FRAMEWORK_OPTIONS : ITEM_FRAMEWORK_OPTIONS;
    const withheld = withheldFromRun(frameworkOptions);
    if (out.type === "list") {
      entry.value = createPaginatedFunction(fold((input, ctx) => callRun(stripFrameworkOnlyOptions(input, withheld), ctx)), {
        sdkContext: context,
        schema: descriptor.inputSchema,
        name: descriptor.name,
        frameworkOptions,
        defaultPageSize: out.defaultPageSize,
        adaptPage: out.adaptPage,
        annotator: boundAnnotator,
        finalizePage: (page, callOptions) => applyListOutputPolicy(page, outputPolicy(callOptions)),
        getDeprecation: () => entry.deprecation,
        getStability: () => normalizeStability(entry)
      });
    } else if (out.type === "item") {
      const itemCore = async (input, ctx) => applyItemOutputPolicy(await callRun(stripFrameworkOnlyOptions(input, withheld), ctx), outputPolicy(input));
      entry.value = createFunction(fold(itemCore), {
        sdkContext: context,
        schema: descriptor.inputSchema,
        name: descriptor.name,
        frameworkOptions,
        annotator: boundAnnotator,
        getDeprecation: () => entry.deprecation,
        getStability: () => normalizeStability(entry)
      });
    } else {
      const rawValidates = descriptor.outputSchema !== undefined && !descriptor.skipOutputValidation;
      const validateRaw = (out2) => {
        const policy = outputPolicy(undefined);
        if (isPromiseLike(out2)) {
          return Promise.resolve(out2).then((value) => applyRawOutputPolicy(value, policy));
        }
        return applyRawOutputPolicy(out2, policy);
      };
      entry.value = createRawFunction((input, ctx) => {
        const out2 = fold(callRun)(input, ctx);
        return rawValidates ? validateRaw(out2) : out2;
      }, {
        sdkContext: context,
        name: descriptor.name,
        schema: descriptor.skipInputValidation ? undefined : descriptor.inputSchema,
        positional: descriptor.positional,
        annotator: boundAnnotator,
        getDeprecation: () => entry.deprecation,
        getStability: () => normalizeStability(entry)
      });
    }
    const canonicalValue = entry.value;
    if (descriptor.positional) {
      const names = descriptor.positional;
      const pack = (args) => {
        const packed = {};
        names.forEach((name, i) => {
          if (i < args.length)
            packed[name] = args[i];
        });
        return packed;
      };
      const internalValue = (...args) => canonicalValue(pack(args), INTERNAL_CALL);
      entry.value = (...args) => canonicalValue(pack(args));
      entry.internalValue = internalValue;
      entry.bindInternal = (opts) => bindInternalTwin({
        ...opts,
        withContext: (ctx) => {
          return (...args) => canonicalValue(pack(args), ctx);
        },
        internalValue
      });
      entry.positional = names;
    } else {
      const internalValue = (input) => canonicalValue(input, INTERNAL_CALL);
      entry.internalValue = internalValue;
      entry.bindInternal = (opts) => bindInternalTwin({
        ...opts,
        withContext: (ctx) => (input) => canonicalValue(input, ctx),
        internalValue
      });
    }
    plugins[id] = entry;
  }
}
function buildPropertyEntry(descriptor, id, context, states) {
  const plugins = context.plugins;
  const base = {
    pluginType: "property",
    name: descriptor.name,
    descriptor,
    ...pickDefined(descriptor, PROPERTY_META_KEYS),
    dynamicMembers: descriptor.dynamicMembers
  };
  if (descriptor.privileged)
    return { ...base, value: context };
  if (descriptor.get) {
    const get = descriptor.get;
    const importBindings = descriptor.importBindings;
    return {
      ...base,
      getValue: (callContext) => get({
        imports: buildImports({ plugins, importBindings, ctx: callContext }),
        state: states.get(id),
        callContext
      })
    };
  }
  return { ...base, value: descriptor.value };
}
function runSetup(descriptors, context, states) {
  const plugins = context.plugins;
  const done = /* @__PURE__ */ new Set;
  const running = /* @__PURE__ */ new Set;
  const ensureSetup = (id) => {
    if (done.has(id))
      return;
    const descriptor = descriptors.get(id);
    if (!descriptor || descriptor.pluginType === "aggregate" || descriptor.pluginType === "method-override" || isStandIn(descriptor)) {
      done.add(id);
      return;
    }
    if (running.has(id)) {
      throw new Error(`createSdk: dependency cycle at "${id}".`);
    }
    running.add(id);
    for (const { id: depId } of descriptor.importBindings)
      ensureSetup(depId);
    const recordDisposer = () => {
      const dispose = descriptor.dispose;
      if (!dispose)
        return;
      context.disposers?.push({
        id,
        dispose: (input) => dispose({
          imports: buildImports({
            plugins,
            importBindings: descriptor.importBindings,
            frameworkOrigin: true
          }),
          state: states.get(id),
          input
        })
      });
    };
    states.set(id, descriptor.setup?.({
      imports: buildImports({
        plugins,
        importBindings: descriptor.importBindings
      })
    }));
    recordDisposer();
    if (descriptor.pluginType === "property") {
      assertDynamicMemberRoot(plugins[id]);
    }
    running.delete(id);
    done.add(id);
  };
  for (const id of descriptors.keys())
    ensureSetup(id);
}
function valueEntryOf(entry, id) {
  if (entry.pluginType === "hook" || entry.pluginType === "method-override") {
    throw new Error(`"${id}" is a ${entry.pluginType} and has no value to bind.`);
  }
  return entry;
}
var CoreDisposeError = class extends Error {
  constructor(errors) {
    super(`disposeSdk: ${errors.length} dispose callback(s) failed.`);
    this.name = "CoreDisposeError";
    this.errors = errors;
    Object.setPrototypeOf(this, new.target.prototype);
  }
};
function disposeSdk(sdk, input) {
  const context = getContext(sdk);
  if (context.disposed)
    return context.disposed;
  const disposers = context.disposers ?? [];
  context.disposed = (async () => {
    const errors = [];
    for (let i = disposers.length - 1;i >= 0; i--) {
      try {
        await disposers[i].dispose(input);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0)
      throw new CoreDisposeError(errors);
  })();
  return context.disposed;
}
function resolveAggregates(descriptors, context) {
  const plugins = context.plugins;
  for (const [id, descriptor] of descriptors) {
    if (descriptor.pluginType !== "aggregate")
      continue;
    const exports = {};
    for (const [binding, child] of Object.entries(descriptor.exports)) {
      const entry = plugins[child.id];
      if (!entry || entry.pluginType === "hook" || entry.pluginType === "method-override") {
        throw new Error(`createSdk: export "${binding}" resolves to "${child.id}", which has no value. A defineHook or defineOverride belongs in \`imports\`, not \`exports\`: neither surfaces a value.`);
      }
      bindValue({ target: exports, key: binding, entry });
    }
    plugins[id] = {
      pluginType: "aggregate",
      name: descriptor.name,
      descriptor,
      exports
    };
  }
}
function assembleMiddleware(descriptors, context, states) {
  const plugins = context.plugins;
  for (const id of topoOrder(descriptors)) {
    const descriptor = descriptors.get(id);
    if (!descriptor || descriptor.pluginType !== "hook" || !descriptor.wrap) {
      continue;
    }
    for (const [targetBinding, fn] of Object.entries(descriptor.wrap)) {
      const edge = descriptor.importBindings.find((b) => b.binding === targetBinding);
      if (!edge) {
        throw new Error(`createSdk: wrap target "${targetBinding}" in hook "${id}" is not a direct dependency. A wrap target must be a declared import of the wrapping hook.`);
      }
      const target = plugins[edge.id];
      if (!target || target.pluginType !== "method") {
        throw new Error(`createSdk: wrap target "${targetBinding}" in hook "${id}" does not resolve to a method.`);
      }
      if (target.output?.type === "list") {
        throw new Error(`createSdk: wrap target "${targetBinding}" in hook "${id}" resolves to a list-output method, which does not support wrapping yet.`);
      }
      target.chain.push({
        run: (bag) => fn({ ...bag, state: states.get(id) }),
        owner: descriptor
      });
    }
  }
}
function assembleHooks(descriptors, context, states) {
  const plugins = context.plugins;
  for (const id of topoOrder(descriptors)) {
    const descriptor = descriptors.get(id);
    if (!descriptor || descriptor.pluginType !== "hook")
      continue;
    plugins[id] = { pluginType: "hook", name: descriptor.name, descriptor };
    if (!descriptor.observe && !descriptor.annotator)
      continue;
    const { observe, annotator } = descriptor;
    const state = states.get(id);
    const contributed = {};
    if (observe?.onMethodStart || observe?.onMethodEnd) {
      const imports = buildImports({
        plugins,
        importBindings: descriptor.importBindings,
        frameworkOrigin: true
      });
      if (observe.onMethodStart) {
        const onStart = observe.onMethodStart;
        contributed.onMethodStart = (input) => {
          runIsolatedObserver(() => onStart({ imports, input, state }));
        };
      }
      if (observe.onMethodEnd) {
        const onEnd = observe.onMethodEnd;
        contributed.onMethodEnd = (input) => {
          runIsolatedObserver(() => onEnd({ imports, input, state }));
        };
      }
    }
    if (annotator) {
      const annotatorFn = annotator;
      contributed.annotator = ({ methodName, input }) => {
        try {
          return annotatorFn({ methodName, input, state });
        } catch {
          return {};
        }
      };
    }
    context.hooks = buildHooks(context.hooks, contributed);
  }
}
function createSdk(root, options) {
  assertPluginArgument(root, { caller: "createSdk", asRoot: true });
  assertNotReservedKeys({
    keys: root.pluginType === "aggregate" ? Object.keys(root.exports) : [root.name],
    caller: "createSdk"
  });
  const context = {
    plugins: /* @__PURE__ */ Object.create(null),
    hooks: {},
    surface: /* @__PURE__ */ Object.create(null),
    disposers: []
  };
  const plugins = materialize(collectPlugins({
    root,
    caller: "createSdk",
    applied: context.plugins,
    configuration: options?.configuration
  }), context);
  if (root.pluginType === "method" || root.pluginType === "property") {
    context.surface[root.name] = root.id;
    const sdk = buildSurface(context);
    bindValue({
      target: sdk,
      key: root.name,
      entry: valueEntryOf(plugins[root.id], root.id)
    });
    return sdk;
  }
  if (root.pluginType === "aggregate")
    recordExportSurface(context, root.exports);
  return buildSurface(context, plugins[root.id].exports);
}
var CORE_SIGNAL_SYMBOL = Symbol.for("kitcore.signal");
function isCoreSignal(value) {
  return Boolean(value && typeof value === "object" && value[CORE_SIGNAL_SYMBOL] === true);
}
function describeUnclaimedConnection(connection) {
  const delimiterIndex = connection.indexOf(":");
  if (delimiterIndex === -1) {
    return 'no auth provider claimed this connection, and it carries no "scheme:" prefix';
  }
  return `no auth provider claimed the "${connection.slice(0, delimiterIndex)}" connection scheme`;
}
var authorizeHttpRequestPlugin = defineMethod({
  name: "authorizeHttpRequest",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input }) => {
    const { connection } = input.request;
    if (connection != null) {
      throw createCoreError({
        code: CoreErrorCode.Unknown,
        message: `authorizeHttpRequest: ${describeUnclaimedConnection(connection)}, so the request was not sent.`
      });
    }
    return input.request;
  }
});
var HTTP_FETCH_ID = "kitcore/httpFetch";
var httpFetchPluginRef = declareOptionalProperty({ id: HTTP_FETCH_ID });
function toFetchInput(request) {
  const init = { ...request };
  const { url } = request;
  delete init.url;
  delete init.connection;
  return { url, init };
}
var dispatchHttpRequestPlugin = defineMethod({
  name: "dispatchHttpRequest",
  namespace: "kitcore",
  imports: [httpFetchPluginRef],
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input, imports }) => {
    const { url, init } = toFetchInput(input.request);
    return (imports.httpFetch ?? fetch)(url, init);
  }
});
var prepareHttpRequestPlugin = defineMethod({
  name: "prepareHttpRequest",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input }) => input.request
});
var receiveHttpResponsePlugin = defineMethod({
  name: "receiveHttpResponse",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input }) => input.response
});
var attemptHttpRequestPlugin = defineMethod({
  name: "attemptHttpRequest",
  namespace: "kitcore",
  imports: [
    declareDefault({ plugin: prepareHttpRequestPlugin }),
    declareDefault({ plugin: authorizeHttpRequestPlugin }),
    declareDefault({ plugin: dispatchHttpRequestPlugin }),
    declareDefault({ plugin: receiveHttpResponsePlugin })
  ],
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input, imports }) => {
    const { attempt } = input;
    const preparedRequest = await imports.prepareHttpRequest({
      request: input.request,
      attempt
    });
    const authorizedRequest = await imports.authorizeHttpRequest({
      request: preparedRequest,
      attempt
    });
    const response = await imports.dispatchHttpRequest({
      request: authorizedRequest,
      attempt
    });
    return imports.receiveHttpResponse({
      request: authorizedRequest,
      response,
      attempt
    });
  }
});
function isReplayableBody(body) {
  if (body == null || typeof body !== "object")
    return true;
  return typeof Blob !== "undefined" && body instanceof Blob || typeof FormData !== "undefined" && body instanceof FormData || typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams || body instanceof ArrayBuffer || ArrayBuffer.isView(body);
}
function withStringUrl(request) {
  return typeof request.url === "string" ? request : { ...request, url: String(request.url) };
}
var initializeHttpRequestPlugin = defineMethod({
  name: "initializeHttpRequest",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input }) => {
    const request = withStringUrl(input.request);
    return {
      ...input.operation,
      request,
      replayable: isReplayableBody(request.body)
    };
  }
});
var RETRY_HTTP_REQUEST_OPTIONS_ID = "kitcore/retryHttpRequestOptions";
var retryHttpRequestOptionsPluginRef = declareOptionalProperty({ id: RETRY_HTTP_REQUEST_OPTIONS_ID });
var DEFAULT_MAX_ATTEMPTS = 3;
var DEFAULT_MAX_DELAY_MILLISECONDS = 60000;
var DEFAULT_RETRY_STATUSES = [429, 500, 502, 503, 504];
var DEFAULT_NON_IDEMPOTENT_RETRY_STATUSES = [429];
var DEFAULT_IDEMPOTENT_METHODS = [
  "GET",
  "HEAD",
  "PUT",
  "DELETE",
  "OPTIONS",
  "TRACE"
];
var BASE_BACKOFF_MILLISECONDS = 1000;
var MIN_BACKOFF_MILLISECONDS = 100;
var JITTER_FACTOR = 0.5;
var EPOCH_THRESHOLD_SECONDS = 1e9;
function directedDelayMilliseconds(response) {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number.parseInt(retryAfter, 10);
    if (!Number.isNaN(seconds))
      return Math.max(0, seconds * 1000);
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date))
      return Math.max(0, date - Date.now());
  }
  if (response.status !== 429)
    return;
  const reset = response.headers.get("x-ratelimit-reset");
  if (reset) {
    const resetValue = Number.parseInt(reset, 10);
    if (!Number.isNaN(resetValue)) {
      return resetValue >= EPOCH_THRESHOLD_SECONDS ? Math.max(0, resetValue * 1000 - Date.now()) : Math.max(0, resetValue * 1000);
    }
  }
  return;
}
function backoffMilliseconds(attemptNumber) {
  const base = BASE_BACKOFF_MILLISECONDS * 2 ** (attemptNumber - 1);
  return base + Math.random() * JITTER_FACTOR * base;
}
function clampBackoffMilliseconds(attemptNumber, maxDelayMilliseconds) {
  return Math.max(Math.min(backoffMilliseconds(attemptNumber), maxDelayMilliseconds), MIN_BACKOFF_MILLISECONDS);
}
function abortReason(signal) {
  const reason = signal?.reason;
  return reason ?? new Error("The request was aborted.");
}
function sleep(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(finish, milliseconds);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      resolve();
    }
    function cancel() {
      clearTimeout(timer);
      reject(abortReason(signal));
    }
    if (signal?.aborted)
      return cancel();
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
function isIdempotent(request, idempotentMethods) {
  const method = (request.method ?? "GET").toUpperCase();
  return idempotentMethods.includes(method);
}
var retryHttpRequestPlugin = defineHook({
  name: "retryHttpRequest",
  imports: [attemptHttpRequestPlugin, retryHttpRequestOptionsPluginRef],
  wrap: {
    attemptHttpRequest: async ({ input, imports, next }) => {
      const options = imports.retryHttpRequestOptions ?? {};
      const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
      const maxDelayMilliseconds = options.maxDelayMilliseconds ?? DEFAULT_MAX_DELAY_MILLISECONDS;
      const idempotentMethods = options.idempotentMethods ?? DEFAULT_IDEMPOTENT_METHODS;
      const statuses = isIdempotent(input.request, idempotentMethods) ? options.retryStatuses ?? DEFAULT_RETRY_STATUSES : options.nonIdempotentRetryStatuses ?? DEFAULT_NON_IDEMPOTENT_RETRY_STATUSES;
      const notifyRetry = (notice) => {
        try {
          const observed = options.onRetry?.({
            ...notice,
            request: input.attempt.operation.request,
            operationId: input.attempt.operation.operationId
          });
          if (isPromiseLike(observed)) {
            observed.then(undefined, () => {});
          }
        } catch {}
      };
      for (let attemptNumber = 1;; attemptNumber++) {
        const attempt = {
          ...input.attempt,
          attemptNumber,
          state: {}
        };
        let response;
        try {
          response = await next({ ...input, attempt });
        } catch (error) {
          if (!options.retryOnError || !canRetry(attemptNumber, maxAttempts, input.attempt.operation.replayable)) {
            throw error;
          }
          const errorDelay = clampBackoffMilliseconds(attemptNumber, maxDelayMilliseconds);
          notifyRetry({
            attemptNumber,
            delayMilliseconds: errorDelay,
            error
          });
          await sleep(errorDelay, attempt.signal);
          continue;
        }
        if (!statuses.includes(response.status) || !canRetry(attemptNumber, maxAttempts, input.attempt.operation.replayable)) {
          return response;
        }
        const directed = directedDelayMilliseconds(response);
        if (directed != null && directed > maxDelayMilliseconds)
          return response;
        const delay = directed ?? clampBackoffMilliseconds(attemptNumber, maxDelayMilliseconds);
        notifyRetry({ attemptNumber, delayMilliseconds: delay, response });
        await response.body?.cancel().catch(() => {});
        await sleep(delay, attempt.signal);
      }
    }
  }
});
function canRetry(attemptNumber, maxAttempts, replayable) {
  return attemptNumber < maxAttempts && replayable;
}
function createOperationId() {
  return globalThis.crypto?.randomUUID?.() ?? `http-${Date.now()}`;
}
var sendHttpRequestPlugin = defineMethod({
  name: "sendHttpRequest",
  namespace: "kitcore",
  imports: [
    declareDefault({ plugin: initializeHttpRequestPlugin }),
    declareDefault({ plugin: attemptHttpRequestPlugin })
  ],
  inputSchema: custom(),
  skipInputValidation: true,
  run: async ({ input, imports }) => {
    const start2 = {
      operationId: createOperationId(),
      signal: input.signal
    };
    const operation = await imports.initializeHttpRequest({
      request: input,
      operation: start2
    });
    return imports.attemptHttpRequest({
      request: operation.request,
      attempt: {
        attemptNumber: 1,
        operation,
        signal: operation.signal,
        state: {}
      }
    });
  }
});
var fetchPlugin = defineMethod({
  name: "fetch",
  namespace: "kitcore",
  imports: [declareDefault({ plugin: sendHttpRequestPlugin })],
  positional: ["url", "init"],
  inputSchema: custom(),
  skipInputValidation: true,
  run: ({ input, imports }) => {
    const { url, init } = input;
    return imports.sendHttpRequest({ url, ...init });
  }
});
var defaultConnectionSchemePlugin = defineMethod({
  name: "defaultConnectionScheme",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: () => {
    return;
  }
});
var normalizeConnectionPlugin = defineMethod({
  name: "normalizeConnection",
  namespace: "kitcore",
  imports: [declareDefault({ plugin: defaultConnectionSchemePlugin })],
  inputSchema: custom(),
  skipInputValidation: true,
  run: ({ input, imports }) => {
    const { connection } = input;
    if (connection == null) {
      return;
    }
    const delimiterIndex = connection.indexOf(":");
    if (delimiterIndex !== -1) {
      return {
        connection,
        scheme: connection.slice(0, delimiterIndex),
        value: connection.slice(delimiterIndex + 1)
      };
    }
    const scheme = imports.defaultConnectionScheme({ connection });
    return {
      connection,
      scheme,
      value: connection
    };
  }
});
var resolveConnectionPlugin = defineMethod({
  name: "resolveConnection",
  namespace: "kitcore",
  inputSchema: custom(),
  skipInputValidation: true,
  run: ({ input }) => input.connection
});
// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk-core/dist/v0/schemas/connections.js
var ConnectionSchema = object({
  id: number2().describe("Unique identifier for the connection"),
  date: string2().describe("Date created"),
  lastchanged: string2().optional().describe("Date last changed"),
  account_id: number2().describe("Account ID associated with this connection"),
  customuser_id: number2().optional().describe("Custom user ID (if applicable)"),
  selected_api: string2().describe("Selected API key (internal identifier)"),
  slug: string2().nullable().optional().describe("Human-readable app slug for this connection's integration (e.g. 'google-sheets'). Null when no slug is registered for the app."),
  destination_selected_api: string2().nullable().optional().describe("Destination API key (if applicable)"),
  is_invite_only: boolean2().describe("Whether the connection is invite-only"),
  is_private: boolean2().describe("Whether the connection is private"),
  shared_with_all: boolean2().describe("Whether the connection is shared with all users"),
  is_stale: string2().optional().describe("Stale status string"),
  is_shared: string2().optional().describe("Shared status string"),
  marked_stale_at: string2().nullable().optional().describe("Date when marked stale"),
  label: string2().nullable().optional().describe("User label for the connection"),
  identifier: string2().nullable().optional().describe("Identifier"),
  title: string2().nullable().optional().describe("Title of the connection"),
  url: string2().optional().describe("URL to the connection resource"),
  groups: array(record(string2(), unknown()).describe("Groups associated with the connection")).optional().describe("Array of groups associated with the connection"),
  members: string2().optional().describe("Members associated with the connection"),
  permissions: record(string2(), boolean2()).optional().describe("Permissions for the connection"),
  public_id: string2().optional().describe("Public UUID for the connection"),
  account_public_id: string2().optional().describe("Public UUID for the associated account"),
  customuser_public_id: string2().optional().describe("Public UUID for the associated custom user")
});
var ConnectionItemSchema = ConnectionSchema.omit({
  selected_api: true,
  customuser_id: true
}).extend({
  id: string2().describe("Unique identifier for the connection"),
  account_id: string2().describe("Account ID associated with this connection"),
  implementation_id: string2().optional().describe("Implementation ID (was selected_api)"),
  profile_id: string2().optional().describe("Profile ID (was customuser_id)"),
  is_expired: string2().optional().describe("Whether the connection is expired (mapped from is_stale)"),
  expired_at: string2().nullable().optional().describe("Date when connection expired (mapped from marked_stale_at)"),
  app_key: string2().optional().describe("App Key extracted from implementation_id"),
  app_version: string2().optional().describe("App Version extracted from implementation_id")
});
var ConnectionsResponseSchema = object({
  count: number2().describe("Total number of items"),
  next: string2().nullable().optional().describe("Cursor for the next page of results (if available)"),
  previous: string2().nullable().optional().describe("Cursor for the previous page of results (if available)"),
  results: array(ConnectionSchema).describe("Array of connection items")
});
var GetConnectionParamSchema = object({
  connectionId: string2().describe("Connection ID to retrieve")
}).describe("Get a specific connection by ID");
var ListConnectionsQuerySchema = object({
  app_key: string2().optional().describe("Filter connections by app key (e.g., 'SlackCLIAPI' or slug like 'github')"),
  connection_ids: string2().optional().describe("Comma-separated list of connection IDs to filter by"),
  search: string2().optional().describe("Search term to filter connections by title"),
  title: string2().optional().describe("Filter connections by exact title match (searches first, then filters locally)"),
  account_id: string2().optional().describe("Filter connections by account ID"),
  owner: string2().optional().describe("Filter by owner, 'me' for your own connections or a specific user ID"),
  is_expired: boolean2().optional().describe("Filter by expired status (true = expired only, false = non-expired only)"),
  page_size: number2().min(1).optional().describe("Number of connections per page"),
  offset: string2().optional().describe("Pagination offset from previous response")
}).describe("Query parameters for listing connections");
var ListConnectionsResponseSchema = object({
  data: array(ConnectionItemSchema).describe("Array of connection items"),
  links: object({
    next: string2().nullable().optional().describe("Fully qualified URL for the next page of results (if available), e.g. https://sdkapi.zapier.com/api/v0/connections?offset=100&page_size=50")
  }).describe("Pagination links for navigating through results"),
  meta: object({
    count: number2().describe("Total number of items"),
    limit: number2().describe("Number of items per page"),
    offset: number2().describe("Offset of the current page")
  }).describe("Metadata for the paginated result set")
}).describe("Response schema for listing connections");

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/policy-context/dist/index.js
var ParsedUrlSchema = object({
  scheme: string2().describe('URL scheme, e.g. "https"'),
  host: string2().describe('Hostname, e.g. "api.example.com"'),
  port: number2().int().describe("Port number (defaults to 443 for https, 80 for http)"),
  path: string2().describe('URL path, e.g. "/v1/foo"'),
  query: record(string2(), array(string2())).describe("Query parameters as key to string array mapping")
}).meta({
  id: "ParsedUrl",
  description: "Parsed URL components for policy condition matching"
});
var DEFAULT_PORTS = {
  http: 80,
  https: 443
};
function parseUrl(raw) {
  const url = new URL(raw);
  const scheme = url.protocol.slice(0, -1).toLowerCase();
  const host = url.hostname.toLowerCase();
  const port = url.port ? parseInt(url.port, 10) : DEFAULT_PORTS[scheme] ?? 0;
  const path = url.pathname || "/";
  const query = {};
  for (const [key, value] of url.searchParams) {
    if (!query[key]) {
      query[key] = [];
    }
    query[key].push(value);
  }
  return { scheme, host, port, path, query };
}
var HttpRequestContextSchema = object({
  request_type: literal("http_request").describe("Context type discriminator"),
  method: string2().max(10).transform((m) => m.toUpperCase()).describe("HTTP method"),
  url: ParsedUrlSchema,
  headers: record(string2(), string2()).describe("Filtered headers (IGNORED_HEADERS excluded, keys lowercased)"),
  body: string2().max(65536).nullable().describe("Raw body string"),
  body_json: unknown().pipe(json()).nullable().describe("Parsed JSON body (if applicable)"),
  connection_id: string2().max(255).optional().describe("Zapier connection ID used for this request"),
  reason: string2().max(1024).optional().describe("Optional human-readable reason for the request")
}).meta({ id: "HttpRequestContext" });
var ActionTypeSchema = _enum([
  "filter",
  "read",
  "read_bulk",
  "run",
  "search",
  "search_and_write",
  "search_or_write",
  "write"
]).meta({ id: "action_type", description: "Canonical Zapier action type." });
var ACTION_RESOURCE_SEGMENT_PATTERN = /^[A-Za-z0-9._+-]+(?:@[A-Za-z0-9._+-]+)?$/;
var ACTION_KEY_SEGMENT_PATTERN = /^[A-Za-z0-9._+:-]+(?:@[A-Za-z0-9._+:-]+)?$/;
function parseActionResource(resource) {
  const segments = resource.split("/");
  if (segments.length !== 4 || segments[0] !== "action") {
    throw new Error(`action resource must be action/{selected_api}/{action_type}/{action_key}: got ${resource}`);
  }
  const [, selectedApi, actionTypeRaw, actionKey] = segments;
  if (!selectedApi || !actionTypeRaw || !actionKey) {
    throw new Error(`action resource has empty segment: ${resource}`);
  }
  const actionType = ActionTypeSchema.safeParse(actionTypeRaw);
  if (!actionType.success) {
    throw new Error(`action resource has unknown action_type "${actionTypeRaw}": ${resource}`);
  }
  if (!ACTION_RESOURCE_SEGMENT_PATTERN.test(selectedApi)) {
    throw new Error(`action resource has invalid selected_api segment "${selectedApi}": ${resource}`);
  }
  if (!ACTION_KEY_SEGMENT_PATTERN.test(actionKey)) {
    throw new Error(`action resource has invalid action_key segment "${actionKey}": ${resource}`);
  }
  return {
    selected_api: selectedApi,
    action_type: actionType.data,
    action_key: actionKey
  };
}
var ActionRunContextInputSchema = object({
  request_type: literal("action_run").describe("Context type discriminator"),
  resource: string2().max(1024).optional().describe("Canonical action resource, e.g. action/Slack@1.0.0/write/send_message"),
  selected_api: string2().max(255).optional().meta({
    deprecated: true,
    description: "Legacy: app identifier, e.g. Slack@1.0.0. Prefer `resource`."
  }),
  action_type: ActionTypeSchema.optional().meta({
    deprecated: true,
    description: "Legacy: canonical Zapier action type. Prefer `resource`."
  }),
  action_key: string2().max(255).optional().meta({
    deprecated: true,
    description: "Legacy: action key, e.g. send_message. Prefer `resource`."
  }),
  connection_id: string2().max(255).optional().describe("Zapier connection ID used for this request"),
  inputs: unknown().pipe(json()).optional().describe("Action input parameters"),
  reason: string2().max(1024).optional().describe("Optional human-readable reason for the request")
}).meta({
  id: "ActionRunContext",
  description: "Action run context. The canonical shape carries the action identity in a single `resource` field of the form `action/{selected_api}/{action_type}/{action_key}`. The legacy `{selected_api, action_type, action_key}` shape is also accepted on input during the migration window \u2014 approvalsapi normalizes it to the canonical form before storage."
});
var ActionRunContextSchema = ActionRunContextInputSchema.transform((input, ctx) => {
  const resource = input.resource ?? (input.selected_api && input.action_type && input.action_key ? `action/${input.selected_api}/${input.action_type}/${input.action_key}` : undefined);
  if (resource === undefined) {
    ctx.addIssue({
      code: "custom",
      message: "action_run context requires either `resource` or all of `selected_api`/`action_type`/`action_key`"
    });
    return NEVER;
  }
  try {
    parseActionResource(resource);
  } catch (err) {
    ctx.addIssue({
      code: "custom",
      message: err instanceof Error ? err.message : String(err)
    });
    return NEVER;
  }
  return {
    request_type: "action_run",
    resource,
    ...input.connection_id !== undefined && {
      connection_id: input.connection_id
    },
    ...input.inputs !== undefined && { inputs: input.inputs },
    ...input.reason !== undefined && { reason: input.reason }
  };
});
var RequestContextSchema = union([HttpRequestContextSchema, ActionRunContextSchema]).meta({
  id: "RequestContext",
  description: "Union of request context shapes, keyed on `request_type`.",
  discriminator: {
    propertyName: "request_type",
    mapping: {
      http_request: "#/components/schemas/HttpRequestContext",
      action_run: "#/components/schemas/ActionRunContext"
    }
  }
});
var IGNORED_HEADERS = /* @__PURE__ */ new Set([
  "authorization",
  "x-relay-authorization",
  "x-relay-authentication-id",
  "x-api-key",
  "cookie",
  "set-cookie",
  "proxy-authorization",
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "accept-encoding",
  "user-agent",
  "accept",
  "accept-language",
  "sec-fetch-mode",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "x-is-interactive-session",
  "x-relay-callback-url"
]);
function buildActionResource(parts) {
  return `action/${parts.selected_api}/${parts.action_type}/${parts.action_key}`;
}
var BuildHttpRequestContextOptionsSchema = object({
  method: string2(),
  url: string2(),
  headers: record(string2(), union([string2(), array(string2()), _undefined3()])).optional(),
  body: string2().nullable().optional(),
  body_json: json().optional(),
  connection_id: string2().optional()
});
function buildHttpRequestContext(options) {
  const parsed = BuildHttpRequestContextOptionsSchema.parse(options);
  const rawUrl = parsed.url.includes("://") ? parsed.url : `https://${parsed.url}`;
  const url = parseUrl(rawUrl);
  const headers = {};
  if (parsed.headers) {
    for (const [key, value] of Object.entries(parsed.headers)) {
      const lowerKey = key.toLowerCase();
      if (!IGNORED_HEADERS.has(lowerKey) && typeof value === "string") {
        headers[lowerKey] = value;
      }
    }
  }
  let body_json = null;
  if (parsed.body_json !== undefined) {
    body_json = parsed.body_json;
  } else if (parsed.body) {
    const contentType = headers["content-type"];
    const isJson = typeof contentType === "string" && (contentType.includes("application/json") || contentType.includes("application/") && contentType.includes("+json"));
    if (isJson) {
      try {
        body_json = JSON.parse(parsed.body);
      } catch {}
    }
  }
  return HttpRequestContextSchema.parse({
    request_type: "http_request",
    method: parsed.method.toUpperCase(),
    url,
    headers,
    body: parsed.body ?? null,
    body_json,
    connection_id: parsed.connection_id
  });
}
var BuildActionRunContextOptionsSchema = object({
  selected_api: string2().regex(ACTION_RESOURCE_SEGMENT_PATTERN, {
    message: "selected_api must contain only [A-Za-z0-9._@+-] (no globs, slashes, or whitespace)"
  }),
  action_type: ActionTypeSchema,
  action_key: string2().regex(ACTION_KEY_SEGMENT_PATTERN, {
    message: "action_key must contain only [A-Za-z0-9._@:+-] (no globs, slashes, or whitespace)"
  }),
  connection_id: string2().optional(),
  inputs: json().optional(),
  reason: string2().optional()
});
function buildActionRunContext(options) {
  const parsed = BuildActionRunContextOptionsSchema.parse(options);
  return ActionRunContextSchema.parse({
    request_type: "action_run",
    resource: buildActionResource({
      selected_api: parsed.selected_api,
      action_type: parsed.action_type,
      action_key: parsed.action_key
    }),
    connection_id: parsed.connection_id,
    inputs: parsed.inputs,
    reason: parsed.reason
  });
}
var AccessLevelSchema = _enum(["read", "read_write"]);
var READ_HTTP_METHODS = ["GET", "HEAD", "OPTIONS"];
var READ_ACTION_TYPES = [
  "read",
  "read_bulk",
  "search"
];
var READ_HTTP_METHOD_SET = new Set(READ_HTTP_METHODS);
var READ_ACTION_TYPE_SET = new Set(READ_ACTION_TYPES);

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk-core/dist/v0/schemas/apps.js
var ImplementationMetaSchema = object({
  id: string2().describe("Unique identifier for the implementation"),
  name: string2().describe("Display name of the implementation"),
  slug: string2().describe("URL-friendly slug identifier"),
  age_in_days: number2().optional().describe("Number of days since the implementation was created"),
  auth_type: string2().optional().describe("Authentication type (e.g., oauth2, api_key)"),
  banner: string2().optional().describe("Banner message or status indicator"),
  categories: array(object({
    id: number2().describe("Unique identifier for the category"),
    name: string2().describe("Display name of the category"),
    slug: string2().describe("URL-friendly slug for the category")
  })).optional().describe("Categories the implementation belongs to"),
  images: object({
    url_16x16: string2().optional().describe("16x16 pixel icon URL"),
    url_32x32: string2().optional().describe("32x32 pixel icon URL"),
    url_64x64: string2().optional().describe("64x64 pixel icon URL"),
    url_128x128: string2().optional().describe("128x128 pixel icon URL")
  }).optional().describe("Icon images at various sizes"),
  popularity: number2().optional().describe("Popularity score for ranking apps"),
  has_filters: boolean2().optional().describe("Whether the app has filter actions"),
  has_reads: boolean2().optional().describe("Whether the app has read actions"),
  has_searches: boolean2().optional().describe("Whether the app has search actions"),
  has_searches_or_writes: boolean2().optional().describe("Whether the app has search or write actions"),
  has_upfront_fields: boolean2().optional().describe("Whether the app has upfront input fields"),
  has_writes: boolean2().optional().describe("Whether the app has write actions"),
  is_beta: boolean2().optional().describe("Whether the app is in beta"),
  is_built_in: boolean2().optional().describe("Whether the app is a built-in Zapier app"),
  is_deprecated: boolean2().optional().describe("Whether the app is deprecated"),
  is_featured: boolean2().optional().describe("Whether the app is featured"),
  is_hidden: boolean2().optional().describe("Whether the app is hidden from listings"),
  is_invite: boolean2().optional().describe("Whether the app is invite-only"),
  is_premium: boolean2().optional().describe("Whether the app requires a premium plan"),
  is_public: boolean2().optional().describe("Whether the app is publicly available"),
  is_upcoming: boolean2().optional().describe("Whether the app is upcoming/not yet released"),
  version: string2().optional().describe("Version string of the app"),
  visibility: string2().optional().describe("Visibility status (e.g., public, private)"),
  actions: object({
    read: number2().optional().describe("Number of read actions"),
    read_bulk: number2().optional().describe("Number of bulk read actions"),
    write: number2().optional().describe("Number of write actions"),
    search: number2().optional().describe("Number of search actions"),
    search_or_write: number2().optional().describe("Number of search-or-write actions"),
    search_and_write: number2().optional().describe("Number of search-and-write actions"),
    filter: number2().optional().describe("Number of filter actions")
  }).optional().describe("Count of available actions by type"),
  description: string2().optional().describe("Description of the app"),
  primary_color: string2().optional().describe("Primary brand color (hex)"),
  secondary_color: string2().optional().describe("Secondary brand color (hex)"),
  classification: string2().optional().describe("App classification category"),
  api_docs_url: string2().optional().describe("URL to API documentation"),
  image: string2().optional().describe("Default image URL for the app")
});
var ImplementationsMetaResponseSchema = object({
  count: number2().describe("Total number of results"),
  next: string2().nullable().optional().describe("URL for the next page of results"),
  previous: string2().nullable().optional().describe("URL for the previous page of results"),
  results: array(ImplementationMetaSchema).describe("Array of implementation metadata")
});
var AppItemSchema = ImplementationMetaSchema.omit({
  name: true,
  id: true
}).extend({
  title: string2().describe("Display name of the app"),
  key: string2().describe("App key (versionless implementation name)"),
  implementation_id: string2().describe("Full implementation ID including version"),
  version: string2().optional().describe("App version")
});
var ListAppsQuerySchema = object({
  appKeys: string2().optional().describe("Deprecated: Use app_keys instead. Comma-separated list of app keys to filter by (e.g., 'SlackCLIAPI' or slugs like 'github,slack')"),
  app_keys: string2().optional().describe("Comma-separated list of app keys to filter by (e.g., 'SlackCLIAPI' or slugs like 'github,slack')"),
  search: string2().optional().describe("Search term to filter apps by name"),
  pageSize: number2().min(1).optional().describe("Deprecated: Use page_size instead. Number of apps per page"),
  page_size: number2().min(1).optional().describe("Number of apps per page"),
  offset: string2().optional().describe("Pagination offset from previous response")
}).describe("Query parameters for listing apps");
var ListAppsResponseSchema = object({
  data: array(AppItemSchema).describe("Array of app items"),
  links: object({
    next: string2().nullable().optional().describe("Fully qualified URL for the next page of results (if available)")
  }).describe("Pagination links for navigating through results"),
  meta: object({
    count: number2().describe("Number of items in current page"),
    limit: number2().describe("Number of items per page"),
    offset: number2().describe("Offset of the current page")
  }).describe("Metadata for the paginated result set")
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk-core/dist/v0/schemas/implementations.js
var ImplementationMetaSchema2 = object({
  id: string2().describe("Unique identifier for the implementation"),
  name: string2().describe("Display name of the implementation"),
  slug: string2().describe("URL-friendly slug identifier"),
  age_in_days: number2().optional().describe("Number of days since the implementation was created"),
  auth_type: string2().optional().describe("Authentication type (e.g., oauth2, api_key)"),
  banner: string2().optional().describe("Banner message or status indicator"),
  categories: array(object({
    id: number2().describe("Unique identifier for the category"),
    name: string2().describe("Display name of the category"),
    slug: string2().describe("URL-friendly slug for the category")
  })).optional().describe("Categories the implementation belongs to"),
  images: object({
    url_16x16: string2().optional().describe("16x16 pixel icon URL"),
    url_32x32: string2().optional().describe("32x32 pixel icon URL"),
    url_64x64: string2().optional().describe("64x64 pixel icon URL"),
    url_128x128: string2().optional().describe("128x128 pixel icon URL")
  }).optional().describe("Icon images at various sizes"),
  popularity: number2().optional().describe("Popularity score for ranking apps"),
  has_filters: boolean2().optional().describe("Whether the app has filter actions"),
  has_reads: boolean2().optional().describe("Whether the app has read actions"),
  has_searches: boolean2().optional().describe("Whether the app has search actions"),
  has_searches_or_writes: boolean2().optional().describe("Whether the app has search or write actions"),
  has_upfront_fields: boolean2().optional().describe("Whether the app has upfront input fields"),
  has_writes: boolean2().optional().describe("Whether the app has write actions"),
  is_beta: boolean2().optional().describe("Whether the app is in beta"),
  is_built_in: boolean2().optional().describe("Whether the app is a built-in Zapier app"),
  is_deprecated: boolean2().optional().describe("Whether the app is deprecated"),
  is_featured: boolean2().optional().describe("Whether the app is featured"),
  is_hidden: boolean2().optional().describe("Whether the app is hidden from listings"),
  is_invite: boolean2().optional().describe("Whether the app is invite-only"),
  is_premium: boolean2().optional().describe("Whether the app requires a premium plan"),
  is_public: boolean2().optional().describe("Whether the app is publicly available"),
  is_upcoming: boolean2().optional().describe("Whether the app is upcoming/not yet released"),
  version: string2().optional().describe("Version string of the app"),
  visibility: string2().optional().describe("Visibility status (e.g., public, private)"),
  actions: object({
    read: number2().optional().describe("Number of read actions"),
    read_bulk: number2().optional().describe("Number of bulk read actions"),
    write: number2().optional().describe("Number of write actions"),
    search: number2().optional().describe("Number of search actions"),
    search_or_write: number2().optional().describe("Number of search-or-write actions"),
    search_and_write: number2().optional().describe("Number of search-and-write actions"),
    filter: number2().optional().describe("Number of filter actions")
  }).optional().describe("Count of available actions by type"),
  description: string2().optional().describe("Description of the app"),
  primary_color: string2().optional().describe("Primary brand color (hex)"),
  secondary_color: string2().optional().describe("Secondary brand color (hex)"),
  classification: string2().optional().describe("App classification category"),
  api_docs_url: string2().optional().describe("URL to API documentation"),
  image: string2().optional().describe("Default image URL for the app")
});
var ImplementationsMetaResponseSchema2 = object({
  count: number2().describe("Total number of results"),
  next: string2().nullable().optional().describe("URL for the next page of results"),
  previous: string2().nullable().optional().describe("URL for the previous page of results"),
  results: array(ImplementationMetaSchema2).describe("Array of implementation metadata")
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk-core/dist/v0/schemas/client-credentials.js
var ClientCredentialsScopeSchema = _enum(["credentials", "external"]);
var IdentityClientCredentialsBaseSchema = object({
  client_id: string2(),
  name: string2()
});
var IdentityClientCredentialsItemSchema = IdentityClientCredentialsBaseSchema.extend({
  allowed_scopes: array(string2()).nullable().optional(),
  created: string2().datetime().nullable().optional(),
  updated: string2().datetime().optional()
});
var IdentityClientCredentialsCreatedItemSchema = IdentityClientCredentialsBaseSchema.extend({
  client_secret: string2()
});
var IdentityClientCredentialsListResponseSchema = object({
  count: number2(),
  next: string2().nullable().optional(),
  previous: string2().nullable().optional(),
  results: array(IdentityClientCredentialsItemSchema)
});
var ClientCredentialsBaseSchema = object({
  client_id: string2().describe("The public identifier (Client ID) of the OAuth application"),
  name: string2().describe("Human-readable name of the OAuth application")
});
var ClientCredentialsItemSchema = ClientCredentialsBaseSchema.extend({
  allowed_scopes: array(ClientCredentialsScopeSchema).describe("List of OAuth scopes that this application is allowed to request"),
  created_at: string2().datetime().nullable().optional().describe("When the application was created (ISO 8601)"),
  updated_at: string2().datetime().optional().describe("When the application was last updated (ISO 8601)")
});
var ClientCredentialsCreatedItemSchema = ClientCredentialsBaseSchema.extend({
  client_secret: string2().describe("The client secret (only shown once on creation)")
});
var ListClientCredentialsQuerySchema = object({
  pageSize: exports_coerce.number().int().min(1).max(100).optional().describe("Deprecated: Use page_size instead. Number of items per page (default: 100, max: 100)"),
  page_size: exports_coerce.number().int().min(1).max(100).optional().describe("Number of items per page (default: 100, max: 100)"),
  offset: exports_coerce.number().int().min(0).optional().describe("Pagination offset")
}).describe("Query parameters for listing client credentials");
var ListClientCredentialsResponseSchema = object({
  data: array(ClientCredentialsItemSchema).describe("Array of client credentials"),
  links: object({
    next: string2().nullable().optional().describe("URL for the next page of results (if available)")
  }).describe("Pagination links"),
  meta: object({
    count: number2().describe("Total number of items"),
    limit: number2().describe("Number of items per page"),
    offset: number2().describe("Offset of the current page")
  }).describe("Pagination metadata")
}).describe("Response for listing client credentials");
var CreateClientCredentialsRequestSchema = object({
  name: string2().min(1).max(255).describe("Human-readable name for the client credentials"),
  allowed_scopes: array(ClientCredentialsScopeSchema).min(1).describe("List of OAuth scopes that this application will be allowed to request"),
  policy: record(string2(), unknown()).optional().describe("Policy document to attach to the credentials")
}).describe("Request body for creating client credentials");
var CreateClientCredentialsResponseSchema = object({
  data: ClientCredentialsCreatedItemSchema.describe("The created client credentials (includes client_secret)")
}).describe("Response for creating client credentials");
var DeleteClientCredentialsParamSchema = object({
  clientId: string2().describe("The client ID of the credentials to delete")
});

// ../../../../dev/ai-sharing/brian-setup/tend/contexts/node_modules/@zapier/zapier-sdk/dist/chunk-A2GMUMK3.mjs
var ZAPIER_BASE_URL = globalThis.process?.env?.ZAPIER_BASE_URL || "https://zapier.com";
function getZapierSdkService() {
  return globalThis.process?.env?.ZAPIER_SDK_SERVICE;
}
function getZapierCorrelationId() {
  return globalThis.process?.env?.ZAPIER_CORRELATION_ID || undefined;
}
function getZapierCausationId() {
  return globalThis.process?.env?.ZAPIER_CAUSATION_ID || undefined;
}
var MAX_PAGE_LIMIT = 1e4;
var DEFAULT_PAGE_SIZE = 100;
var DEFAULT_ACTION_TIMEOUT_MILLISECONDS = 180000;
var ACTION_RUNS_PATH = "/zapier/api/actions/v1/runs";
function parseIntEnvVar(name) {
  const value = globalThis.process?.env?.[name];
  if (value === undefined)
    return;
  const parsed = parseInt(value, 10);
  if (isNaN(parsed)) {
    console.warn(`[zapier-sdk] Invalid value for ${name}: "${value}" (expected integer)`);
    return;
  }
  return parsed;
}
var ZAPIER_MAX_NETWORK_RETRIES = parseIntEnvVar("ZAPIER_MAX_NETWORK_RETRIES") ?? 3;
var maxNetworkRetryDelaySecondsEnv = parseIntEnvVar("ZAPIER_MAX_NETWORK_RETRY_DELAY_SECONDS");
var ZAPIER_MAX_NETWORK_RETRY_DELAY_MILLISECONDS = (maxNetworkRetryDelaySecondsEnv != null ? maxNetworkRetryDelaySecondsEnv * 1000 : undefined) ?? parseIntEnvVar("ZAPIER_MAX_NETWORK_RETRY_DELAY_MS") ?? 60000;
var MAX_CONCURRENCY_LIMIT = 1e4;
function parseConcurrencyEnvVar(name) {
  const value = globalThis.process?.env?.[name];
  if (!value)
    return;
  if (value === "Infinity")
    return Infinity;
  if (/^[1-9]\d*$/.test(value)) {
    const parsed = parseInt(value, 10);
    if (parsed <= MAX_CONCURRENCY_LIMIT)
      return parsed;
  }
  console.warn(`[zapier-sdk] Invalid value for ${name}: "${value}" (expected positive integer 1-${MAX_CONCURRENCY_LIMIT} or "Infinity")`);
  return;
}
var ZAPIER_MAX_CONCURRENT_REQUESTS = parseConcurrencyEnvVar("ZAPIER_MAX_CONCURRENT_REQUESTS") ?? 200;
function getZapierApprovalMode() {
  const value = globalThis.process?.env?.ZAPIER_APPROVAL_MODE;
  if (value === "disabled" || value === "poll" || value === "throw")
    return value;
  return;
}
function getZapierOpenAutoModeApprovalsInBrowser() {
  const value = globalThis.process?.env?.ZAPIER_OPEN_AUTO_MODE_APPROVALS_IN_BROWSER;
  if (value === undefined)
    return;
  return value === "true";
}
function getZapierDefaultApprovalMode() {
  const isInteractive = !!globalThis.process?.stdin?.isTTY && !!globalThis.process?.stdout?.isTTY;
  return isInteractive ? "poll" : "throw";
}
var DEFAULT_APPROVAL_TIMEOUT_MILLISECONDS = 10 * 60 * 1000;
var DEFAULT_MAX_APPROVAL_RETRIES = 2;
var AppKeyPropertySchema = withPositional(string2().min(1).describe("App key (e.g., 'SlackCLIAPI' or slug like 'github')"));
var AppPropertySchema = withPositional(string2().min(1).describe("App slug (e.g., 'github'), implementation name (e.g., 'SlackCLIAPI'), or versioned ID (e.g., 'github@1.2.3')"));
var ActionTypePropertySchema = _enum([
  "read",
  "read_bulk",
  "write",
  "run",
  "search",
  "search_or_write",
  "search_and_write",
  "filter"
]).describe("Action type that matches the action's defined type");
var ActionKeyPropertySchema = string2().min(1).describe("Action key to execute");
var ActionPropertySchema = withPositional(string2().min(1).describe("Action key (e.g., 'send_message' or 'find_row')"));
var InputFieldPropertySchema = withPositional(string2().min(1).describe("Input field key to get choices for"));
var ConnectionIdPropertySchema = union([string2(), number2().int().positive()]).describe("Connection ID to use for this action");
var AuthenticationIdPropertySchema = ConnectionIdPropertySchema.meta({
  deprecated: true
});
var ConnectionPropertySchema = union([string2(), number2().int().positive()]).describe("Connection alias or connection ID (UUID or positive integer). Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly.");
var InputsPropertySchema = record(string2(), unknown()).describe("Input parameters for the action");
var LimitPropertySchema = number2().int().min(1).max(MAX_PAGE_LIMIT).default(50).describe("Maximum number of items to return");
var OffsetPropertySchema = number2().int().min(0).default(0).describe("Number of items to skip for pagination");
var OutputPropertySchema = string2().describe("Output file path");
var DebugPropertySchema = boolean2().default(false).describe("Enable debug logging");
var ParamsPropertySchema = record(string2(), unknown()).describe("Additional parameters");
var ActionTimeoutSecondsPropertySchema = number2().min(1).optional().describe(`Maximum time to wait for action completion in seconds (default: ${DEFAULT_ACTION_TIMEOUT_MILLISECONDS / 1000})`);
var ActionTimeoutMillisecondsPropertySchema = number2().min(1000).optional().describe(`Maximum time to wait for action completion in milliseconds (default: ${DEFAULT_ACTION_TIMEOUT_MILLISECONDS})`);
var TablePropertySchema = withPositional(string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table"));
var RecordPropertySchema = withPositional(string2().regex(/^[A-Z0-9]{26}$/, "Record ID must be a valid ULID").describe("The unique identifier of the record"));
var RecordsPropertySchema = array(string2().regex(/^[A-Z0-9]{26}$/, "Record ID must be a valid ULID")).min(1).max(100).describe("Record IDs to operate on");
var FieldsPropertySchema = array(union([string2(), number2()])).describe('Fields to operate on. Accepts field names (e.g., "Email") or IDs (e.g., "f6", "6", or 6).');
var AppsPropertySchema = array(string2()).describe("Filter by app keys (e.g., 'SlackCLIAPI' or slug like 'github')");
var TablesPropertySchema = array(string2()).describe("Filter by specific table IDs");
var ConnectionsPropertySchema = array(string2()).describe("List of connection IDs to filter by");
var TriggerInboxPropertySchema = withPositional(string2().min(1).describe("Trigger inbox identifier \u2014 UUID or key. Non-UUID values are resolved by key via the inbox list endpoint."));
var TriggerInboxKeyPropertySchema = string2().min(1).max(100).describe("Inbox key; unique per (user, account). Enables get-or-create on createTriggerInbox.");
var TriggerInboxNamePropertySchema = string2().min(1).max(100).describe("Inbox name; unique per (user, account). Enables get-or-create on createTriggerInbox.");
var LeasePropertySchema = string2().min(1).describe("Lease ID returned from leaseTriggerInboxMessages");
var LeaseSecondsPropertySchema = number2().int().min(1).max(3600).describe("Seconds until the lease expires; messages return to available if not acked. API default is 300 (5 minutes).");
var LeaseLimitPropertySchema = number2().int().min(1).max(100).describe("Maximum messages to lease in a single batch (1-100)");
var ZapierError = class extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "ZapierError";
    this.code = "ZAPIER_ERROR";
    if (options.statusCode !== undefined)
      this.statusCode = options.statusCode;
    if (options.errors !== undefined)
      this.errors = options.errors;
    if (options.cause !== undefined)
      this.cause = options.cause;
    if (options.response !== undefined)
      this.response = options.response;
    Object.setPrototypeOf(this, new.target.prototype);
    Object.defineProperty(this, CORE_ERROR_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: true,
      writable: false
    });
  }
};
var ZapierValidationError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierValidationError";
    this.code = "ZAPIER_VALIDATION_ERROR";
    this.details = options.details;
  }
};
var ZapierUnknownError = class extends ZapierError {
  constructor() {
    super(...arguments);
    this.name = "ZapierUnknownError";
    this.code = "ZAPIER_UNKNOWN_ERROR";
  }
};
var ZapierAuthenticationError = class extends ZapierError {
  constructor() {
    super(...arguments);
    this.name = "ZapierAuthenticationError";
    this.code = "ZAPIER_AUTHENTICATION_ERROR";
  }
};
var zapierAdaptError = (options) => {
  switch (options.code) {
    case CoreErrorCode.Validation:
      return new ZapierValidationError(options.message, {
        cause: options.cause,
        details: options.details
      });
    case CoreErrorCode.Unknown:
      return new ZapierUnknownError(options.message, {
        cause: options.cause
      });
    default:
      return new ZapierError(options.message, { cause: options.cause });
  }
};
var ZapierApiError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierApiError";
    this.code = "ZAPIER_API_ERROR";
  }
};
var ZapierAppNotFoundError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierAppNotFoundError";
    this.code = "ZAPIER_APP_NOT_FOUND_ERROR";
    this.appKey = options.appKey;
  }
};
var ZAPIER_NOT_FOUND_ERROR_SYMBOL = Symbol.for("zapier.error.notFound");
var ZapierNotFoundError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierNotFoundError";
    this.code = "ZAPIER_NOT_FOUND_ERROR";
    Object.defineProperty(this, ZAPIER_NOT_FOUND_ERROR_SYMBOL, {
      value: true,
      enumerable: false,
      configurable: true,
      writable: false
    });
  }
};
var ZapierResourceNotFoundError = class extends ZapierNotFoundError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierResourceNotFoundError";
    this.code = "ZAPIER_RESOURCE_NOT_FOUND_ERROR";
    this.resourceType = options.resourceType;
    this.resourceId = options.resourceId;
  }
};
var ZapierConfigurationError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierConfigurationError";
    this.code = "ZAPIER_CONFIGURATION_ERROR";
    this.configType = options.configType;
  }
};
var ZapierTimeoutError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierTimeoutError";
    this.code = "ZAPIER_TIMEOUT_ERROR";
    this.attempts = options.attempts;
    this.maxAttempts = options.maxAttempts;
  }
};
var ZapierActionError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierActionError";
    this.code = "ZAPIER_ACTION_ERROR";
    this.appKey = options.appKey;
    this.actionKey = options.actionKey;
  }
  get actionErrors() {
    return this.errors;
  }
};
var ZapierConflictError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierConflictError";
    this.code = "ZAPIER_CONFLICT_ERROR";
    this.resourceType = options.resourceType;
    this.meta = options.meta;
  }
};
var ZapierRateLimitError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierRateLimitError";
    this.code = "ZAPIER_RATE_LIMIT_ERROR";
    this.rateLimit = options.rateLimit ?? {};
    this.retries = options.retries ?? 0;
  }
};
var ZapierApprovalError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierApprovalError";
    this.code = "ZAPIER_APPROVAL_ERROR";
    this.approvalId = options.approvalId;
    this.approvalStatus = options.status;
    this.approvalUrl = options.approvalUrl;
    this.pollUrl = options.pollUrl;
    this.streamUrl = options.streamUrl;
    this.reason = options.reason;
  }
};
var ZapierRelayError = class extends ZapierError {
  constructor(message, options = {}) {
    super(message, options);
    this.name = "ZapierRelayError";
    this.code = "ZAPIER_RELAY_ERROR";
    if (options.retryable !== undefined)
      this.retryable = options.retryable;
  }
};
function hasZapierErrorCode(value, code) {
  return isCoreError(value) && value.code === code;
}
function isZapierError(value) {
  return isCoreError(value);
}
function isZapierValidationError(value) {
  return hasZapierErrorCode(value, "ZAPIER_VALIDATION_ERROR");
}
function isZapierAuthenticationError(value) {
  return hasZapierErrorCode(value, "ZAPIER_AUTHENTICATION_ERROR");
}
function isZapierAppNotFoundError(value) {
  return hasZapierErrorCode(value, "ZAPIER_APP_NOT_FOUND_ERROR");
}
function isZapierNotFoundError(value) {
  return isCoreError(value) && value[ZAPIER_NOT_FOUND_ERROR_SYMBOL] === true;
}
function isZapierTimeoutError(value) {
  return hasZapierErrorCode(value, "ZAPIER_TIMEOUT_ERROR");
}
function isZapierSignal(value) {
  return isCoreSignal(value);
}
function isZapierReleaseTriggerMessageSignal(value) {
  return isCoreSignal(value) && value.code === "ZAPIER_RELEASE_TRIGGER_MESSAGE_SIGNAL";
}
function isZapierAbortDrainSignal(value) {
  return isCoreSignal(value) && value.code === "ZAPIER_ABORT_DRAIN_SIGNAL";
}
var TriggerInboxCommandBaseSchema = object({
  inbox: TriggerInboxPropertySchema,
  onMessage: _function().optional().meta({ exampleRequired: true }).describe("Per-message handler. Resolves to ack; rejects to release-or-leave per `releaseOnError`. Throw `ZapierReleaseTriggerMessageSignal` to release explicitly, or `ZapierAbortDrainSignal` to stop after the current batch."),
  concurrency: number2().int().min(1).optional().describe("Per-message handler workers running in parallel. Defaults to `leaseLimit`, or 1 if neither is set."),
  leaseLimit: number2().int().min(1).max(100).optional().describe("Per-lease HTTP batch size. Defaults to `concurrency`, or 1 if neither is set."),
  leaseSeconds: LeaseSecondsPropertySchema.optional(),
  releaseOnError: boolean2().optional().describe("If true, errors release the message when the drain finishes. If false (default), errors leave it leased until the lease timeout. `ZapierReleaseTriggerMessageSignal` always releases regardless."),
  continueOnError: boolean2().optional().describe("If false (default, fail-fast), the first handler error rejects and stops the drain. If true, handler errors are observed via `onError` and the drain continues. SDK-level errors (lease / ack / release) reject regardless."),
  onError: _function().optional().describe("Per-message error observer for `continueOnError: true`. Called with the failure and the message; control-flow signals are filtered out. Throws from `onError` are swallowed."),
  signal: custom((v) => v instanceof AbortSignal).optional().describe("Abort signal. Aborting cancels in-flight HTTP, releases unprocessed messages, and resolves cleanly. Errors during shutdown still reject.")
});
var DrainTriggerInboxSchema = TriggerInboxCommandBaseSchema.extend({
  maxMessages: number2().int().min(1).optional().describe("Cap total messages drained. Defaults to draining the inbox until empty.")
}).describe("Drain an existing trigger inbox: lease currently-available messages and process them via onMessage. Returns when the inbox is empty, maxMessages is reached, the abort signal fires, or a fatal error rejects.");
var WatchTriggerInboxSchema = TriggerInboxCommandBaseSchema.extend({
  maxDrainIntervalSeconds: number2().int().min(1).optional().describe("Maximum seconds between safety drain attempts (default: 300). The watcher subscribes to SSE notifications for near-real-time wake-ups; this interval is the backstop that guarantees forward progress if SSE events are missed or the connection drops undetected.")
}).describe("Continuously consume a trigger inbox: drain currently-available messages, then subscribe to SSE notifications for new arrivals, until aborted. Stop via the `signal` AbortSignal or by throwing `ZapierAbortDrainSignal` from a handler. Transient drain failures (5xx, 429, network blips) retry indefinitely with bounded backoff; real-time wake-up and drain health warnings print to stderr. Resolves cleanly on abort; rejects on a fatal error or a fail-fast handler error.");
var ActionExecutionInputSchema = object({
  inputs: record(string2(), unknown()).optional(),
  connectionId: ConnectionIdPropertySchema.optional().meta({
    deprecated: true
  }),
  connection: ConnectionPropertySchema.optional(),
  authenticationId: AuthenticationIdPropertySchema.optional().meta({
    deprecated: true
  }),
  timeoutSeconds: ActionTimeoutSecondsPropertySchema,
  timeoutMs: ActionTimeoutMillisecondsPropertySchema.meta({
    deprecated: true
  })
}).describe("Execute an action with the given inputs for the bound app, as an alternative to runAction").meta({
  aliases: {
    connectionId: "connection",
    authenticationId: "connection"
  }
});
var AppFactoryInputSchema = object({
  connectionId: ConnectionIdPropertySchema.optional().meta({
    deprecated: true
  }),
  connection: ConnectionPropertySchema.optional(),
  authenticationId: AuthenticationIdPropertySchema.optional().meta({
    deprecated: true
  })
}).describe("Bind a connection alias or numeric connectionId to an app").meta({
  aliases: { connectionId: "connection", authenticationId: "connection" }
});
function isJwt(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return false;
  }
  const base64UrlPattern = /^[A-Za-z0-9_-]+$/;
  return parts.every((part) => part.length > 0 && base64UrlPattern.test(part));
}
function parseJwt(token) {
  if (!isJwt(token)) {
    return null;
  }
  return token.split(".");
}
function getAuthorizationHeader(token) {
  if (isJwt(token)) {
    return `JWT ${token}`;
  }
  return `Bearer ${token}`;
}
function readJwtPayload(token) {
  const parts = parseJwt(token);
  if (!parts)
    return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8"));
  } catch {
    return null;
  }
  if (payload["sub_type"] === "service" && typeof payload["njwt"] === "string") {
    const nestedParts = parseJwt(payload["njwt"]);
    if (nestedParts) {
      try {
        return JSON.parse(Buffer.from(nestedParts[1], "base64url").toString("utf-8"));
      } catch {}
    }
  }
  return payload;
}
function extractUserIdsFromJwt(token) {
  const payload = readJwtPayload(token);
  if (!payload) {
    return { customuser_id: null, account_id: null };
  }
  const accRaw = payload["zap:acc"];
  const accountId = accRaw != null ? parseInt(String(accRaw), 10) : null;
  const customUserId = payload["sub_type"] === "customuser" && payload["sub"] != null ? parseInt(String(payload["sub"]), 10) : null;
  return {
    customuser_id: customUserId !== null && !isNaN(customUserId) ? customUserId : null,
    account_id: accountId !== null && !isNaN(accountId) ? accountId : null
  };
}
var NO_OP_RELEASE = () => {};
var NO_OP_SEMAPHORE = {
  acquire: async () => NO_OP_RELEASE,
  tryAcquire: () => NO_OP_RELEASE
};
function createSemaphore(maxPermits) {
  if (maxPermits === Infinity) {
    return NO_OP_SEMAPHORE;
  }
  if (!Number.isInteger(maxPermits) || maxPermits <= 0) {
    throw new Error(`maxPermits must be a positive integer or Infinity, got: ${maxPermits}`);
  }
  let permits = maxPermits;
  const waiters = [];
  const release = () => {
    const next = waiters.shift();
    if (next) {
      next.grant();
    } else {
      permits++;
    }
  };
  const makeReleaseOnce = () => {
    let released = false;
    return () => {
      if (released)
        return;
      released = true;
      release();
    };
  };
  return {
    tryAcquire() {
      if (permits > 0) {
        permits--;
        return makeReleaseOnce();
      }
      return null;
    },
    async acquire(signal) {
      if (signal?.aborted) {
        throw signal.reason ?? new DOMException("Aborted", "AbortError");
      }
      if (permits > 0) {
        permits--;
        return makeReleaseOnce();
      }
      return new Promise((resolve2, reject) => {
        const onAbort = () => {
          const idx = waiters.indexOf(waiter);
          if (idx !== -1) {
            waiters.splice(idx, 1);
            waiter.cancel(signal?.reason ?? new DOMException("Aborted", "AbortError"));
          }
        };
        const waiter = {
          grant: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve2(makeReleaseOnce());
          },
          cancel: (reason) => {
            signal?.removeEventListener("abort", onAbort);
            reject(reason);
          }
        };
        signal?.addEventListener("abort", onAbort);
        waiters.push(waiter);
      });
    }
  };
}
var utilModule = null;
var utilPromise = null;
function createDebugLogger(enabled) {
  if (!enabled) {
    return () => {};
  }
  if (!utilPromise) {
    utilPromise = import("node:util").then((util) => {
      utilModule = util;
      return util;
    }).catch(() => {
      utilModule = null;
      return null;
    });
  }
  return (message, data) => {
    if (data === undefined || data === "") {
      console.error(`[Zapier SDK] ${message}`);
      return;
    }
    if (utilModule) {
      const formatted = utilModule.inspect(data, {
        colors: true,
        depth: null,
        breakLength: 80
      });
      console.error(`[Zapier SDK] ${message}`, formatted);
    } else {
      console.error(`[Zapier SDK] ${message}`, data);
    }
  };
}
function censorHeaders(headers) {
  if (!headers)
    return headers;
  const headersObj = new Headers(headers);
  const authKeys = ["authorization", "x-api-key"];
  for (const [key, value] of headersObj.entries()) {
    if (authKeys.some((authKey) => key.toLowerCase() === authKey)) {
      const spaceIndex = value.indexOf(" ");
      if (spaceIndex > 0 && spaceIndex < value.length - 1) {
        const prefix = value.substring(0, spaceIndex + 1);
        const token = value.substring(spaceIndex + 1);
        if (token.length > 12) {
          const start = token.substring(0, 4);
          const end = token.substring(token.length - 4);
          headersObj.set(key, `${prefix}${start}...${end}`);
        } else {
          const firstChar = token.charAt(0);
          headersObj.set(key, `${prefix}${firstChar}...`);
        }
      } else {
        if (value.length > 12) {
          const start = value.substring(0, 4);
          const end = value.substring(value.length - 4);
          headersObj.set(key, `${start}...${end}`);
        } else {
          const firstChar = value.charAt(0);
          headersObj.set(key, `${firstChar}...`);
        }
      }
    }
  }
  return Object.fromEntries(headersObj);
}
function createDebugFetch(options) {
  const { originalFetch, debugLog } = options;
  return async (input, options2) => {
    const startTime = Date.now();
    const url = typeof input === "string" ? input : input.toString();
    const method = options2?.method || "GET";
    debugLog(`\u2192 ${method} ${url}`, {
      headers: censorHeaders(options2?.headers),
      body: options2?.body && typeof options2.body === "string" ? (() => {
        try {
          return JSON.parse(options2.body);
        } catch {
          return options2.body;
        }
      })() : options2?.body
    });
    try {
      const response = await originalFetch(input, options2);
      const duration = Date.now() - startTime;
      debugLog(`\u2190 ${response.status} ${response.statusText} (${duration}ms)`, {
        url,
        method,
        status: response.status
      });
      return response;
    } catch (error) {
      const duration = Date.now() - startTime;
      debugLog(`\u2716 Request failed (${duration}ms)`, {
        url,
        method,
        error: error instanceof Error ? error.message : error
      });
      throw error;
    }
  };
}
var MAX_CONSECUTIVE_ERRORS = 3;
var BASE_ERROR_BACKOFF_MILLISECONDS = 1000;
var JITTER_FACTOR2 = 0.5;
function calculateErrorBackoffMs(baseInterval, errorCount) {
  const jitter = Math.random() * JITTER_FACTOR2 * baseInterval;
  const errorBackoff = Math.min(BASE_ERROR_BACKOFF_MILLISECONDS * (errorCount / 2), baseInterval * 2);
  return Math.floor(baseInterval + jitter + errorBackoff);
}
function sleep2(ms, signal) {
  if (!signal) {
    return new Promise((resolve2) => setTimeout(resolve2, ms));
  }
  if (signal.aborted)
    return Promise.resolve();
  return new Promise((resolve2) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve2();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve2();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
function getAbortSignalApi() {
  const api = AbortSignal;
  return { any: api.any };
}
function isAbortError(err) {
  return err instanceof Error && err.name === "AbortError";
}
function createTimeoutError(timeoutMs) {
  if (typeof DOMException !== "undefined") {
    return new DOMException(`The operation timed out after ${timeoutMs}ms`, "TimeoutError");
  }
  const error = new Error(`The operation timed out after ${timeoutMs}ms`);
  error.name = "TimeoutError";
  return error;
}
function createTimeoutAbortSignal({
  timeoutMs
}) {
  const controller = new AbortController;
  let timer = setTimeout(() => {
    timer = undefined;
    controller.abort(createTimeoutError(timeoutMs));
  }, timeoutMs);
  const maybeUnref = timer.unref;
  if (typeof maybeUnref === "function") {
    maybeUnref.call(timer);
  }
  return {
    signal: controller.signal,
    dispose: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    }
  };
}
function combineAbortSignals({
  handles,
  abortSignalApi = getAbortSignalApi()
}) {
  if (handles.length === 0)
    return;
  if (handles.length === 1)
    return handles[0];
  const disposeInputs = () => {
    for (const handle of handles)
      handle.dispose();
  };
  if (abortSignalApi.any) {
    return {
      signal: abortSignalApi.any(handles.map((h) => h.signal)),
      dispose: disposeInputs
    };
  }
  const controller = new AbortController;
  const listeners = [];
  for (const { signal: source } of handles) {
    if (source.aborted) {
      controller.abort(source.reason);
      return { signal: controller.signal, dispose: disposeInputs };
    }
    const handler = () => controller.abort(source.reason);
    source.addEventListener("abort", handler, { once: true });
    listeners.push({ source, handler });
  }
  return {
    signal: controller.signal,
    dispose: () => {
      for (const { source, handler } of listeners) {
        source.removeEventListener("abort", handler);
      }
      listeners.length = 0;
      disposeInputs();
    }
  };
}
var DEFAULT_TIMEOUT_MILLISECONDS = 180000;
var DEFAULT_SUCCESS_STATUS = 200;
var DEFAULT_PENDING_STATUS = 202;
var DEFAULT_INITIAL_DELAY_MILLISECONDS = 50;
var DEFAULT_MAX_POLLING_INTERVAL_MILLISECONDS = 60000;
var POLLING_STAGES = [
  [125, 125],
  [375, 250],
  [875, 500],
  [1e4, 1000],
  [30000, 2500],
  [60000, 5000],
  [180000, 1e4]
];
function getPollingInterval(elapsedMs) {
  const stage = POLLING_STAGES.find(([threshold]) => elapsedMs < threshold);
  return stage ? stage[1] : DEFAULT_MAX_POLLING_INTERVAL_MILLISECONDS;
}
function makeAbortError() {
  if (typeof DOMException !== "undefined") {
    return new DOMException("Polling was aborted", "AbortError");
  }
  const err = new Error("Polling was aborted");
  err.name = "AbortError";
  return err;
}
var processResponse = async (response, successStatus, pendingStatus, isPending, resultExtractor, errorCount) => {
  if (!response.ok) {
    return {
      status: "continue",
      errorCount: response.status === pendingStatus ? errorCount : errorCount + 1
    };
  }
  if (response.status === successStatus) {
    let resultJson;
    try {
      resultJson = await response.json();
    } catch (error) {
      throw new ZapierApiError("Poll response body was not valid JSON", {
        statusCode: response.status,
        cause: error
      });
    }
    try {
      if (isPending && isPending(resultJson)) {
        return {
          status: "continue",
          errorCount: 0
        };
      }
      return {
        result: resultExtractor(resultJson),
        status: "success",
        errorCount: 0
      };
    } catch (error) {
      return { status: "failed", error, errorCount };
    }
  }
  if (response.status !== pendingStatus) {
    throw new ZapierApiError(`Unexpected response status during polling: ${response.status}`, {
      statusCode: response.status
    });
  }
  return {
    status: "continue",
    errorCount: 0
  };
};
async function pollUntilComplete(options) {
  const {
    fetchPoll,
    timeoutMs = DEFAULT_TIMEOUT_MILLISECONDS,
    initialDelay = DEFAULT_INITIAL_DELAY_MILLISECONDS,
    successStatus = DEFAULT_SUCCESS_STATUS,
    pendingStatus = DEFAULT_PENDING_STATUS,
    isPending,
    resultExtractor = (response) => response,
    signal,
    maxPollingIntervalMs
  } = options;
  if (timeoutMs <= 0) {
    throw new ZapierValidationError("Timeout must be greater than 0", {
      details: { timeoutMs }
    });
  }
  if (initialDelay < 0) {
    throw new ZapierValidationError("Initial delay must be non-negative", {
      details: { initialDelay }
    });
  }
  if (maxPollingIntervalMs !== undefined && maxPollingIntervalMs <= 0) {
    throw new ZapierValidationError("Max polling interval must be greater than 0", {
      details: { maxPollingIntervalMs }
    });
  }
  if (signal?.aborted)
    throw makeAbortError();
  const startTime = Date.now();
  let attempts = 0;
  let errorCount = 0;
  if (initialDelay > 0) {
    await sleep2(initialDelay, signal);
    if (signal?.aborted)
      throw makeAbortError();
  }
  while (true) {
    if (signal?.aborted)
      throw makeAbortError();
    const elapsedTime = Date.now() - startTime;
    if (elapsedTime >= timeoutMs) {
      throw new ZapierTimeoutError(`Operation timed out after ${Math.floor(elapsedTime / 1000)}s (${attempts} attempts)`, {
        attempts
      });
    }
    if (attempts > 0) {
      const interval = getPollingInterval(elapsedTime);
      const waitTime = calculateErrorBackoffMs(interval, errorCount);
      const cappedWaitTime = maxPollingIntervalMs === undefined ? waitTime : Math.min(waitTime, maxPollingIntervalMs);
      await sleep2(cappedWaitTime, signal);
      if (signal?.aborted)
        throw makeAbortError();
    }
    attempts++;
    let terminalThrow;
    try {
      const response = await fetchPoll();
      const pollResult = await processResponse(response, successStatus, pendingStatus, isPending, resultExtractor, errorCount);
      errorCount = pollResult.errorCount;
      if (pollResult.status === "failed") {
        terminalThrow = { error: pollResult.error };
      } else if (pollResult.status === "success") {
        return pollResult.result;
      } else if (errorCount >= MAX_CONSECUTIVE_ERRORS) {
        terminalThrow = {
          error: new ZapierApiError(`Poll request failed: ${response.status} ${response.statusText}`, { statusCode: response.status })
        };
      }
    } catch (error) {
      if (isAbortError(error))
        throw error;
      errorCount++;
      if (errorCount >= MAX_CONSECUTIVE_ERRORS) {
        throw new ZapierApiError(`Failed to poll after ${errorCount} consecutive errors: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error
        });
      }
    }
    if (terminalThrow)
      throw terminalThrow.error;
  }
}
var CORRELATION_CALL_ID = Symbol("zapier.correlationCallId");
function resolveCorrelationId({
  options,
  callId
}) {
  return options?.correlationId || getZapierCorrelationId() || callId || undefined;
}
function resolveCausationId({
  options
}) {
  return options?.causationId || getZapierCausationId();
}
var EPOCH_THRESHOLD_SECONDS2 = 1e9;
function parseRateLimitHeaders(response) {
  const info = {};
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = parseInt(retryAfter, 10);
    if (!isNaN(seconds)) {
      info.retryAfterMs = Math.max(0, seconds * 1000);
    } else {
      const date = Date.parse(retryAfter);
      if (!isNaN(date)) {
        info.retryAfterMs = Math.max(0, date - Date.now());
      }
    }
  }
  const reset = response.headers.get("x-ratelimit-reset");
  if (reset) {
    const resetValue = parseInt(reset, 10);
    if (!isNaN(resetValue)) {
      const isEpoch = resetValue >= EPOCH_THRESHOLD_SECONDS2;
      info.resetMs = isEpoch ? resetValue * 1000 : Date.now() + resetValue * 1000;
      if (info.retryAfterMs === undefined) {
        info.retryAfterMs = isEpoch ? Math.max(0, info.resetMs - Date.now()) : Math.max(0, resetValue * 1000);
      }
    }
  }
  const limit = response.headers.get("x-ratelimit-limit");
  if (limit) {
    const limitNum = parseInt(limit, 10);
    if (!isNaN(limitNum)) {
      info.limit = limitNum;
    }
  }
  const remaining = response.headers.get("x-ratelimit-remaining");
  if (remaining) {
    const remainingNum = parseInt(remaining, 10);
    if (!isNaN(remainingNum)) {
      info.remaining = remainingNum;
    }
  }
  return info;
}
function isPlainObject2(value) {
  if (typeof value !== "object" || value === null)
    return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function isPromiseLike2(value) {
  return (typeof value === "object" || typeof value === "function") && value !== null && "then" in value && typeof value.then === "function";
}
var retryCounts = /* @__PURE__ */ new WeakMap;
function retriesFor(request) {
  return retryCounts.get(request) ?? 0;
}
function createRetryObserver({
  onEvent,
  maxNetworkRetries
}) {
  return ({ request, attemptNumber, delayMilliseconds, response }) => {
    retryCounts.set(request, attemptNumber);
    if (!onEvent || response?.status !== 429)
      return;
    const observed = onEvent({
      type: "api:rate_limit_retry",
      payload: {
        retry: attemptNumber,
        maxNetworkRetries,
        delayMs: delayMilliseconds,
        path: request.url,
        method: request.method ?? "GET",
        rateLimit: parseRateLimitHeaders(response)
      },
      timestamp: Date.now()
    });
    if (isPromiseLike2(observed)) {
      Promise.resolve(observed).catch(() => {});
    }
  };
}
var ClientCredentialsObjectSchema = object({
  type: _enum(["client_credentials"]).optional().meta({ internal: true }),
  clientId: string2().describe("OAuth client ID for authentication.").meta({ valueHint: "id" }),
  clientSecret: string2().describe("OAuth client secret for authentication.").meta({ valueHint: "secret" }),
  baseUrl: string2().optional().describe("Override authentication base URL.").meta({ valueHint: "url" }),
  scope: string2().optional().describe("Authentication scope.").meta({ internal: true })
});
var PkceCredentialsObjectSchema = object({
  type: _enum(["pkce"]).optional().meta({ internal: true }),
  clientId: string2().describe("OAuth client ID for authentication.").meta({ valueHint: "id" }),
  baseUrl: string2().optional().describe("Override authentication base URL.").meta({ valueHint: "url" }),
  scope: string2().optional().describe("Authentication scope.").meta({ internal: true })
});
var CredentialsObjectSchema = union([
  ClientCredentialsObjectSchema,
  PkceCredentialsObjectSchema
]);
var ResolvedCredentialsSchema = union([
  string2().describe("Authentication token.").meta({ valueHint: "token" }),
  CredentialsObjectSchema
]);
var CredentialsFunctionSchema = _function().input([]).output(union([ResolvedCredentialsSchema, promise(ResolvedCredentialsSchema)]));
var CredentialsSchema = union([
  ResolvedCredentialsSchema,
  CredentialsFunctionSchema
]);
function isClientCredentials(credentials) {
  return typeof credentials === "object" && credentials !== null && "clientId" in credentials && "clientSecret" in credentials;
}
function isPkceCredentials(credentials) {
  return typeof credentials === "object" && credentials !== null && "clientId" in credentials && !("clientSecret" in credentials);
}
function isCredentialsObject(credentials) {
  return typeof credentials === "object" && credentials !== null && "clientId" in credentials;
}
function isCredentialsFunction(credentials) {
  return typeof credentials === "function";
}
var emittedOnce = /* @__PURE__ */ new WeakMap;
function emitOnce(onEvent, event) {
  if (!emittedOnce.has(onEvent)) {
    emittedOnce.set(onEvent, /* @__PURE__ */ new Set);
  }
  const fired = emittedOnce.get(onEvent);
  if (!fired.has(event.type)) {
    fired.add(event.type);
    onEvent(event);
  }
}
var { logDeprecation: logDeprecation2, resetDeprecationWarnings: resetDeprecationWarnings2 } = createDeprecationLogger("zapier-sdk");
var { logStabilityNotice: logStabilityNotice2, resetStabilityNotices: resetStabilityNotices2 } = createStabilityNoticeLogger("zapier-sdk");
function withSearchParams({
  url,
  searchParams
}) {
  const result = new URL(url);
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    result.searchParams.set(key, value);
  }
  return result.toString();
}
function getZapierBaseUrl(baseUrl) {
  if (!baseUrl) {
    return;
  }
  try {
    const url = new URL(baseUrl);
    const hostname = url.hostname;
    const hostParts = hostname.split(".");
    if (hostParts.length < 2) {
      return;
    }
    const hasZapierPart = hostParts.some((part) => part === "zapier" || part.startsWith("zapier-"));
    if (!hasZapierPart) {
      return;
    }
    const rootDomain = hostParts.slice(-2).join(".");
    return `${url.protocol}//${rootDomain}`;
  } catch {
    return;
  }
}
function isLocalhostBaseUrl(baseUrl) {
  if (!baseUrl) {
    return false;
  }
  try {
    const { hostname } = new URL(baseUrl);
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}
function getTrackingBaseUrl({
  trackingBaseUrl,
  baseUrl
}) {
  if (trackingBaseUrl) {
    return trackingBaseUrl;
  }
  if (globalThis.process?.env?.ZAPIER_TRACKING_BASE_URL) {
    return globalThis.process?.env?.ZAPIER_TRACKING_BASE_URL;
  }
  if (baseUrl) {
    const zapierBaseUrl = getZapierBaseUrl(baseUrl);
    if (zapierBaseUrl) {
      return zapierBaseUrl;
    }
  }
  if (baseUrl) {
    return baseUrl;
  }
  return ZAPIER_BASE_URL;
}
function deriveAuthBaseUrl(sdkBaseUrl) {
  if (!sdkBaseUrl)
    return;
  return getZapierBaseUrl(sdkBaseUrl);
}
function normalizeCredentialsObject(obj, sdkBaseUrl) {
  const merged = {
    clientSecret: globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_SECRET,
    baseUrl: globalThis.process?.env?.ZAPIER_CREDENTIALS_BASE_URL,
    scope: globalThis.process?.env?.ZAPIER_CREDENTIALS_SCOPE,
    ...obj
  };
  const resolvedBaseUrl = merged.baseUrl || deriveAuthBaseUrl(sdkBaseUrl);
  if (obj.type === "client_credentials" || "clientSecret" in merged && merged.clientSecret) {
    return {
      type: "client_credentials",
      clientId: obj.clientId,
      clientSecret: merged.clientSecret,
      baseUrl: resolvedBaseUrl,
      scope: merged.scope
    };
  }
  return {
    type: "pkce",
    clientId: obj.clientId,
    baseUrl: resolvedBaseUrl,
    scope: merged.scope
  };
}
function resolveCredentialsFromEnv(sdkBaseUrl) {
  if (globalThis.process?.env?.ZAPIER_CREDENTIALS) {
    return globalThis.process?.env?.ZAPIER_CREDENTIALS;
  }
  if (globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_ID) {
    const resolvedBaseUrl = globalThis.process?.env?.ZAPIER_CREDENTIALS_BASE_URL || deriveAuthBaseUrl(sdkBaseUrl);
    if (globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_SECRET) {
      return {
        type: "client_credentials",
        clientId: globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_ID,
        clientSecret: globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_SECRET,
        baseUrl: resolvedBaseUrl,
        scope: globalThis.process?.env?.ZAPIER_CREDENTIALS_SCOPE
      };
    } else {
      return {
        type: "pkce",
        clientId: globalThis.process?.env?.ZAPIER_CREDENTIALS_CLIENT_ID,
        baseUrl: resolvedBaseUrl,
        scope: globalThis.process?.env?.ZAPIER_CREDENTIALS_SCOPE
      };
    }
  }
  if (globalThis.process?.env?.ZAPIER_TOKEN) {
    logDeprecation2("ZAPIER_TOKEN is deprecated. Use ZAPIER_CREDENTIALS instead.");
    return globalThis.process?.env?.ZAPIER_TOKEN;
  }
  if (globalThis.process?.env?.ZAPIER_AUTH_CLIENT_ID) {
    logDeprecation2("ZAPIER_AUTH_CLIENT_ID is deprecated. Use ZAPIER_CREDENTIALS_CLIENT_ID instead.");
    if (globalThis.process?.env?.ZAPIER_AUTH_BASE_URL) {
      logDeprecation2("ZAPIER_AUTH_BASE_URL is deprecated. Use ZAPIER_CREDENTIALS_BASE_URL instead.");
    }
    const resolvedBaseUrl = globalThis.process?.env?.ZAPIER_AUTH_BASE_URL || deriveAuthBaseUrl(sdkBaseUrl);
    return {
      type: "pkce",
      clientId: globalThis.process?.env?.ZAPIER_AUTH_CLIENT_ID,
      baseUrl: resolvedBaseUrl
    };
  }
  return;
}
async function resolveCredentials(options = {}) {
  const { baseUrl } = options;
  if (options.credentials !== undefined) {
    if (isCredentialsFunction(options.credentials)) {
      const resolved = await options.credentials();
      if (typeof resolved === "function") {
        throw new Error("Credentials function returned another function. Credentials functions must return a string or credentials object.");
      }
      if (isCredentialsObject(resolved)) {
        return normalizeCredentialsObject(resolved, baseUrl);
      }
      return resolved;
    }
    if (isCredentialsObject(options.credentials)) {
      return normalizeCredentialsObject(options.credentials, baseUrl);
    }
    return options.credentials;
  }
  if (options.token !== undefined) {
    logDeprecation2("The `token` option is deprecated. Use `credentials` instead.");
    return options.token;
  }
  const envCredentials = resolveCredentialsFromEnv(baseUrl);
  if (envCredentials !== undefined) {
    return envCredentials;
  }
  return;
}
function getClientIdFromCredentials(credentials) {
  if (credentials && isCredentialsObject(credentials)) {
    return credentials.clientId;
  }
  return;
}
function createMemoryCache() {
  const store = /* @__PURE__ */ new Map;
  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry)
        return;
      if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
        store.delete(key);
        return;
      }
      return { value: entry.value, expiresAt: entry.expiresAt };
    },
    async set(key, value, options) {
      const expiresAt = options?.ttl ? Date.now() + options.ttl * 1000 : undefined;
      store.set(key, { value, expiresAt });
    },
    async delete(key) {
      store.delete(key);
    }
  };
}
var DEFAULT_AUTH_BASE_URL = "https://zapier.com";
var pendingExchanges = /* @__PURE__ */ new Map;
var cachedDefaultCache;
function buildCacheKey(options) {
  const sortedScopes = [...options.scopes].sort().join(",");
  return `zapier-sdk/client-credentials/${options.clientId}:${sortedScopes}:${options.baseUrl}`;
}
var TOKEN_EXPIRATION_BUFFER_MILLISECONDS = 300000;
async function resolveCache(options) {
  if (options.cache)
    return options.cache;
  if (cachedDefaultCache !== undefined)
    return cachedDefaultCache;
  const cliLogin = await getCliLogin();
  if (cliLogin?.createCache) {
    try {
      const cache = cliLogin.createCache();
      if (cache) {
        cachedDefaultCache = cache;
        return cache;
      }
    } catch {}
  }
  const fallback = createMemoryCache();
  cachedDefaultCache = fallback;
  return fallback;
}
function entryIsValid(entry) {
  if (entry.expiresAt === undefined)
    return true;
  return entry.expiresAt > Date.now() + TOKEN_EXPIRATION_BUFFER_MILLISECONDS;
}
async function readCachedToken(cacheKey, cache) {
  const cached = await cache.get(cacheKey);
  if (cached && entryIsValid(cached))
    return cached.value;
  return;
}
async function invalidateCachedToken(options) {
  const cacheKey = buildCacheKey(options);
  pendingExchanges.delete(cacheKey);
  const cache = await resolveCache({ cache: options.cache });
  try {
    await cache.delete(cacheKey);
  } catch {}
}
function getTokenEndpointUrl(baseUrl) {
  const base = baseUrl || DEFAULT_AUTH_BASE_URL;
  return `${base}/oauth/token/`;
}
function mergeScopes(credentialsScope, requiredScopes) {
  const scopeSet = /* @__PURE__ */ new Set;
  if (credentialsScope) {
    for (const s of credentialsScope.split(" ")) {
      if (s.trim()) {
        scopeSet.add(s.trim());
      }
    }
  } else {
    scopeSet.add("external");
  }
  if (requiredScopes) {
    for (const s of requiredScopes) {
      scopeSet.add(s);
    }
  }
  return [...scopeSet].sort();
}
async function exchangeClientCredentials(options) {
  const { clientId, clientSecret, baseUrl, scope, requiredScopes, onEvent } = options;
  const fetchFn = options.fetch || globalThis.fetch;
  const tokenUrl = getTokenEndpointUrl(baseUrl);
  const mergedScopes = mergeScopes(scope, requiredScopes);
  const scopeString = mergedScopes.join(" ");
  onEvent?.({
    type: "auth_exchanging",
    payload: {
      message: "Exchanging client credentials for token...",
      operation: "client_credentials"
    },
    timestamp: Date.now()
  });
  const response = await fetchFn(tokenUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
      scope: scopeString,
      audience: "zapier.com"
    })
  });
  if (!response.ok) {
    const errorText = await response.text();
    onEvent?.({
      type: "auth_error",
      payload: {
        message: `Client credentials exchange failed: ${response.status}`,
        error: errorText,
        operation: "client_credentials"
      },
      timestamp: Date.now()
    });
    throw new ZapierAuthenticationError(`Client credentials exchange failed: ${response.status} ${response.statusText}`, { statusCode: response.status });
  }
  const data = await response.json();
  if (!data.access_token) {
    throw new ZapierAuthenticationError("Client credentials response missing access_token");
  }
  onEvent?.({
    type: "auth_success",
    payload: {
      message: "Client credentials exchange successful",
      operation: "client_credentials"
    },
    timestamp: Date.now()
  });
  return {
    accessToken: data.access_token,
    expiresIn: data.expires_in || 3600
  };
}
var cachedCliLogin;
async function getCliLogin() {
  if (cachedCliLogin !== undefined) {
    return cachedCliLogin || undefined;
  }
  try {
    const mod = await Promise.resolve().then(() => (init_no_cli_login(), exports_no_cli_login));
    if (typeof mod.getToken === "function") {
      cachedCliLogin = mod;
      return cachedCliLogin;
    }
  } catch {}
  cachedCliLogin = false;
  return;
}
function isCliLoginAvailable() {
  if (cachedCliLogin === undefined)
    return;
  return cachedCliLogin !== false;
}
function emitAuthResolved(onEvent, mechanism) {
  if (onEvent) {
    emitOnce(onEvent, {
      type: "auth_resolved",
      payload: { mechanism },
      timestamp: Date.now()
    });
  }
}
async function getActiveCredentialsFromCli(baseUrl) {
  const cliLogin = await getCliLogin();
  return cliLogin?.getActiveCredentials?.({ baseUrl });
}
async function getStoredClientCredentialsFromCli(baseUrl) {
  const cliLogin = await getCliLogin();
  return cliLogin?.getStoredClientCredentials?.({ baseUrl });
}
async function getTokenFromCliLogin(options) {
  const cliLogin = await getCliLogin();
  if (!cliLogin)
    return;
  return await cliLogin.getToken(options);
}
async function tryStoredClientCredentialAuth(options) {
  const activeCredential = await getActiveCredentialsFromCli(options.baseUrl);
  if (!activeCredential)
    return;
  const resolvedBaseUrl = activeCredential.baseUrl || options.baseUrl || DEFAULT_AUTH_BASE_URL;
  const mergedScopes = mergeScopes(activeCredential.scopes.join(" "), options.requiredScopes);
  const cacheKey = buildCacheKey({
    clientId: activeCredential.clientId,
    scopes: mergedScopes,
    baseUrl: resolvedBaseUrl
  });
  const cache = await resolveCache(options);
  const pending = pendingExchanges.get(cacheKey);
  if (pending) {
    return {
      token: await pending,
      mechanism: "client_credentials",
      clientId: activeCredential.clientId
    };
  }
  const cached = await readCachedToken(cacheKey, cache);
  if (cached !== undefined) {
    if (options.debug)
      console.error(`[auth] Using cached token (clientId: ${activeCredential.clientId})`);
    emitAuthResolved(options.onEvent, "client_credentials");
    return {
      token: cached,
      mechanism: "client_credentials",
      clientId: activeCredential.clientId
    };
  }
  const storedCredential = await getStoredClientCredentialsFromCli(resolvedBaseUrl);
  if (!storedCredential) {
    await invalidateCachedToken({
      clientId: activeCredential.clientId,
      scopes: activeCredential.scopes,
      baseUrl: resolvedBaseUrl,
      cache: options.cache
    });
    throw new ZapierAuthenticationError(`Stored client credential is missing its secret (clientId: ${activeCredential.clientId}). Run \`zapier-sdk login\` to recreate it.`);
  }
  if (options.debug)
    console.error(`[auth] Using stored client credential (clientId: ${storedCredential.clientId})`);
  const auth = await resolveAuthFromCredentials(storedCredential, options);
  emitAuthResolved(options.onEvent, "client_credentials");
  return {
    token: auth.token,
    mechanism: "client_credentials",
    clientId: activeCredential.clientId
  };
}
async function resolveAuth(options = {}) {
  const credentials = await resolveCredentials({
    credentials: options.credentials,
    token: options.token,
    baseUrl: options.baseUrl
  });
  if (credentials !== undefined) {
    return resolveAuthFromCredentials(credentials, options);
  }
  const storedAuth = await tryStoredClientCredentialAuth(options);
  if (storedAuth !== undefined)
    return storedAuth;
  if (options.debug) {
    console.error("[auth] Using JWT (no stored client credential found)");
  }
  const jwtToken = await getTokenFromCliLogin({
    onEvent: options.onEvent,
    fetch: options.fetch,
    debug: options.debug
  });
  if (jwtToken !== undefined) {
    emitAuthResolved(options.onEvent, "jwt");
    return {
      token: jwtToken,
      mechanism: "jwt",
      clientId: null
    };
  }
  return {
    token: undefined,
    mechanism: "none",
    clientId: null
  };
}
async function resolveAuthToken(options = {}) {
  return (await resolveAuth(options)).token;
}
async function resolveAuthFromCredentials(credentials, options) {
  if (typeof credentials === "string") {
    emitAuthResolved(options.onEvent, "token");
    return {
      token: credentials,
      mechanism: "token",
      clientId: null
    };
  }
  if (isClientCredentials(credentials)) {
    const { clientId } = credentials;
    const mergedScopes = mergeScopes(credentials.scope, options.requiredScopes);
    const resolvedBaseUrl = credentials.baseUrl || options.baseUrl || DEFAULT_AUTH_BASE_URL;
    const cacheKey = buildCacheKey({
      clientId,
      scopes: mergedScopes,
      baseUrl: resolvedBaseUrl
    });
    const cache = await resolveCache(options);
    const cached = await readCachedToken(cacheKey, cache);
    if (cached !== undefined) {
      if (options.debug) {
        console.error(`[auth] Using cached token (clientId: ${clientId})`);
      }
      return {
        token: cached,
        mechanism: "client_credentials",
        clientId: credentials.clientId
      };
    }
    const pending = pendingExchanges.get(cacheKey);
    if (pending) {
      return {
        token: await pending,
        mechanism: "client_credentials",
        clientId: credentials.clientId
      };
    }
    const runLocked = async () => {
      const recheck = await readCachedToken(cacheKey, cache);
      if (recheck !== undefined) {
        if (options.debug) {
          console.error(`[auth] Using cached token (clientId: ${clientId}, locked recheck)`);
        }
        return recheck;
      }
      const { accessToken, expiresIn } = await exchangeClientCredentials({
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret,
        baseUrl: credentials.baseUrl || options.baseUrl,
        scope: credentials.scope,
        requiredScopes: options.requiredScopes,
        fetch: options.fetch,
        onEvent: options.onEvent
      });
      try {
        await cache.set(cacheKey, accessToken, {
          secret: true,
          ttl: expiresIn
        });
      } catch {}
      return accessToken;
    };
    const exchangePromise = (cache.withLock ? cache.withLock(cacheKey, runLocked) : runLocked()).finally(() => {
      pendingExchanges.delete(cacheKey);
    });
    pendingExchanges.set(cacheKey, exchangePromise);
    return {
      token: await exchangePromise,
      mechanism: "client_credentials",
      clientId: credentials.clientId
    };
  }
  if (isPkceCredentials(credentials)) {
    const storedToken = await getTokenFromCliLogin({
      onEvent: options.onEvent,
      fetch: options.fetch,
      credentials,
      debug: options.debug
    });
    if (storedToken) {
      return {
        token: storedToken,
        mechanism: "pkce",
        clientId: null
      };
    }
    throw new Error("PKCE credentials require interactive login. Please run the 'login' command with the CLI first, or use client_credentials flow.");
  }
  throw new Error("Unknown credentials type");
}
async function invalidateCredentialsToken(options) {
  const resolved = await resolveCredentials(options);
  if (!resolved)
    return;
  const clientId = getClientIdFromCredentials(resolved);
  if (clientId && isClientCredentials(resolved)) {
    const scopes = mergeScopes(resolved.scope, options.requiredScopes);
    const baseUrl = resolved.baseUrl || options.baseUrl || DEFAULT_AUTH_BASE_URL;
    await invalidateCachedToken({
      clientId,
      scopes,
      baseUrl,
      cache: options.cache
    });
  }
}
var callerContext = createAsyncContext();
function getCallerContext() {
  try {
    return callerContext.get() ?? {};
  } catch {
    return {};
  }
}
var isTruthy = (value) => {
  const lower = value.toLowerCase();
  return lower === "1" || lower === "true";
};
var isNonEmpty = (value) => value !== "";
var agentDetectors = [
  { name: "claude-code", key: "CLAUDECODE", predicate: isTruthy },
  { name: "github-copilot", key: "COPILOT_AGENT", predicate: isTruthy },
  {
    name: "github-copilot",
    key: "COPILOT_AGENT_SESSION_ID",
    predicate: isNonEmpty
  },
  { name: "cursor", key: "CURSOR_AGENT", predicate: isTruthy },
  { name: "codex", key: "CODEX_SANDBOX", predicate: isNonEmpty },
  { name: "codex", key: "CODEX_THREAD_ID", predicate: isNonEmpty },
  { name: "gemini-cli", key: "GEMINI_CLI", predicate: isTruthy },
  { name: "augment", key: "AUGMENT_AGENT", predicate: isTruthy },
  { name: "cline", key: "CLINE_ACTIVE", predicate: isTruthy },
  { name: "opencode", key: "OPENCODE_CLIENT", predicate: isNonEmpty }
];
function getAgent() {
  try {
    const env = globalThis.process?.env;
    if (!env)
      return null;
    for (const detector of agentDetectors) {
      const value = env[detector.key];
      if (value !== undefined && detector.predicate(value)) {
        return detector.name;
      }
    }
    return null;
  } catch {
    return null;
  }
}
async function* jsonFrames(source) {
  for await (const { data } of source) {
    let frame;
    try {
      frame = { parsed: true, data: JSON.parse(data), raw: data };
    } catch {
      frame = { parsed: false, data: null, raw: data };
    }
    yield frame;
  }
}
function createSseParserStream() {
  let buffer = "";
  let data = "";
  let hasData = false;
  function processLine(line, controller) {
    if (line === "") {
      if (hasData) {
        controller.enqueue({
          data: data.endsWith(`
`) ? data.slice(0, -1) : data
        });
      }
      data = "";
      hasData = false;
      return;
    }
    if (line.startsWith(":"))
      return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" "))
      value = value.slice(1);
    if (field === "data") {
      data += value + `
`;
      hasData = true;
    }
  }
  return new TransformStream({
    transform(chunk, controller) {
      buffer += chunk;
      const newline = /\r\n|\r|\n/g;
      let start = 0;
      let match;
      while ((match = newline.exec(buffer)) !== null) {
        if (match[0] === "\r" && match.index === buffer.length - 1)
          break;
        processLine(buffer.slice(start, match.index), controller);
        start = match.index + match[0].length;
      }
      buffer = buffer.slice(start);
    },
    flush(controller) {
      if (buffer.endsWith("\r")) {
        processLine(buffer.slice(0, -1), controller);
      }
    }
  });
}
var ApprovalReviewChunkSchema = discriminatedUnion("type", [
  object({
    type: literal("text-delta"),
    delta: string2()
  }).passthrough(),
  object({
    type: literal("tool-input-available"),
    toolCallId: string2(),
    toolName: string2()
  }).passthrough(),
  object({
    type: literal("tool-output-available"),
    toolCallId: string2(),
    output: unknown()
  }).passthrough()
]);
var ReportDecisionOutputSchema = object({
  success: boolean2().optional(),
  decision: _enum(["approved", "denied"]),
  reason: string2().optional()
}).passthrough();
async function consumeApprovalReviewStream({
  approvalId,
  streamUrl,
  signal,
  stream,
  emitEvent
}) {
  try {
    const toolNames = /* @__PURE__ */ new Map;
    for await (const frame of stream(streamUrl, {
      method: "GET",
      headers: {
        "Accept-Encoding": "identity"
      },
      signal
    })) {
      if (!frame.parsed)
        continue;
      const payload = parseApprovalReviewStreamPayload(frame.data, toolNames);
      if (!payload)
        continue;
      if (payload.kind === "message") {
        emitEvent("approval:review_message", {
          approvalId,
          streamUrl,
          data: payload.data,
          message: payload.message
        });
        continue;
      }
      emitEvent("approval:review_decision", {
        approvalId,
        streamUrl,
        data: payload.data,
        decision: payload.decision,
        ...payload.reason ? { reason: payload.reason } : {}
      });
    }
  } catch (err) {
    if (isAbortError(err) || signal.aborted)
      return;
    emitEvent("approval:review_stream_error", {
      approvalId,
      streamUrl,
      message: err instanceof Error ? err.message : String(err)
    });
  }
}
function parseApprovalReviewStreamPayload(parsed, toolNames) {
  const chunk = ApprovalReviewChunkSchema.safeParse(parsed);
  if (!chunk.success)
    return;
  switch (chunk.data.type) {
    case "text-delta": {
      const message = chunk.data.delta.trim();
      return message.length > 0 ? { kind: "message", data: parsed, message } : undefined;
    }
    case "tool-input-available":
      toolNames.set(chunk.data.toolCallId, chunk.data.toolName);
      return;
    case "tool-output-available": {
      if (toolNames.get(chunk.data.toolCallId) !== "report_decision") {
        return;
      }
      const decision = ReportDecisionOutputSchema.safeParse(chunk.data.output);
      if (!decision.success)
        return;
      return {
        kind: "decision",
        data: parsed,
        decision: decision.data.decision,
        ...decision.data.reason ? { reason: decision.data.reason } : {}
      };
    }
  }
}
var DEPRECATION_MESSAGE_HEADER = "zapier-sdk-deprecation-message";
var DEPRECATION_ID_HEADER = "zapier-sdk-deprecation-id";
var DEPRECATION_NOTICE_EVENT = "api:deprecation_notice";
var displayedNoticeIds = /* @__PURE__ */ new Set;
function handleDeprecationNotice({
  response,
  canSendDeprecationMessaging,
  onEvent
}) {
  try {
    sniffDeprecationNotice({ response, canSendDeprecationMessaging, onEvent });
  } catch {}
}
function sniffDeprecationNotice({
  response,
  canSendDeprecationMessaging,
  onEvent
}) {
  if (!canSendDeprecationMessaging)
    return;
  const message = response.headers?.get(DEPRECATION_MESSAGE_HEADER);
  if (!message)
    return;
  const id = response.headers.get(DEPRECATION_ID_HEADER) ?? message;
  if (!displayedNoticeIds.has(id)) {
    displayedNoticeIds.add(id);
    console.warn(`[zapier-sdk] Deprecation: ${message}`);
  }
  if (onEvent) {
    const payload = { id, message };
    const deprecation = parseDeprecationDate(response.headers.get("deprecation"));
    if (deprecation !== undefined)
      payload.deprecation = deprecation;
    const maybePromise = onEvent({
      type: DEPRECATION_NOTICE_EVENT,
      payload: { ...payload },
      timestamp: Date.now()
    });
    if (isPromiseLike2(maybePromise)) {
      Promise.resolve(maybePromise).catch(() => {});
    }
  }
}
function parseDeprecationDate(value) {
  if (!value)
    return;
  const match = /^@(-?\d+)$/.exec(value.trim());
  if (!match)
    return;
  return Number(match[1]) * 1000;
}
var RELAY_ERROR_HEADER = "x-relay-error";
var RELAY_TIMEOUT_HEADER = "x-relay-extended-timeout";
var SDK_CORRELATION_HEADER = "zapier-correlation-id";
var SDK_MAX_TIME_HEADER = "x-zapier-sdk-max-time";
var RELAY_NATIVE_TIMEOUT_SECONDS = 30;
var RELAY_TIMEOUT_TIERS = [
  { seconds: 60, headerValue: "1m" },
  { seconds: 180, headerValue: "3m" },
  { seconds: 300, headerValue: "5m" },
  { seconds: 600, headerValue: "10m" }
];
function transformRelayRequestHeaders({
  headers,
  debugLog
}) {
  applyTimeoutTierPolicy({ headers, debugLog });
  applyCorrelationIdPolicy({ headers });
  return headers;
}
function applyCorrelationIdPolicy({ headers }) {
  const correlationId = headers.get(SDK_CORRELATION_HEADER);
  if (correlationId !== null && !isValidRelayCorrelationId(correlationId)) {
    headers.delete(SDK_CORRELATION_HEADER);
  }
}
function applyTimeoutTierPolicy({
  headers,
  debugLog
}) {
  const sdkMaxTimeSeconds = headers.get(SDK_MAX_TIME_HEADER);
  headers.delete(SDK_MAX_TIME_HEADER);
  if (headers.has(RELAY_TIMEOUT_HEADER) || sdkMaxTimeSeconds === null) {
    return;
  }
  const seconds = parsePositiveInteger(sdkMaxTimeSeconds);
  if (seconds === undefined || seconds <= RELAY_NATIVE_TIMEOUT_SECONDS) {
    return;
  }
  const match = RELAY_TIMEOUT_TIERS.find((candidate) => candidate.seconds >= seconds);
  const tier = match ?? RELAY_TIMEOUT_TIERS[RELAY_TIMEOUT_TIERS.length - 1];
  if (!match) {
    debugLog?.(`Relay timeout of ${seconds}s exceeds the largest tier; capping to ${tier.headerValue}`);
  }
  headers.set(RELAY_TIMEOUT_HEADER, tier.headerValue);
}
function transformRelayResponseHeaders({
  headers
}) {
  const relayError = headers.get(RELAY_ERROR_HEADER);
  if (!relayError?.startsWith("Authentication Template Failure")) {
    return headers;
  }
  const templateMatch = relayError.match(/Unable to find template for ([^@]+)@/);
  if (!templateMatch?.[1]) {
    return headers;
  }
  const appName = templateMatch[1].replace(/CLIAPI$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  if (!appName) {
    return headers;
  }
  headers.set(RELAY_ERROR_HEADER, `${appName} does not support direct HTTP requests. Use zapier.apps.{appKey} or zapier.runAction() to use Actions built for this app.`);
  return headers;
}
var RelayCorrelationIdSchema = uuid2();
function isValidRelayCorrelationId(value) {
  return RelayCorrelationIdSchema.safeParse(value).success;
}
function parsePositiveInteger(value) {
  if (!/^[1-9]\d*$/.test(value)) {
    return;
  }
  return Number(value);
}
var pathConfig = {
  "/relay": {
    authHeader: "X-Relay-Authorization",
    pathPrefix: "/api/v0/sdk/relay",
    omitDeprecationMessaging: true,
    override: {
      transformRequestHeaders: transformRelayRequestHeaders,
      transformResponseHeaders: transformRelayResponseHeaders
    }
  },
  "/api/v0/sdk/relay": {
    override: { enabled: false },
    omitDeprecationMessaging: true
  },
  "/api/v0": {},
  "/zapier": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/zapier"
  },
  "/tables": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/tables"
  },
  "/trigger-inbox": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/trigger-inbox"
  },
  "/sdkdurableapi": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/sdkdurableapi"
  },
  "/durableworkflowzaps": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/durableworkflowzaps"
  },
  "/code-substrate-runner": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/code-substrate-runner"
  },
  "/code-substrate-workflows": {
    authHeader: "Authorization",
    pathPrefix: "/api/v0/sdk/code-substrate-workflows"
  },
  "/code-substrate-analyzer": {
    authHeader: "Authorization",
    pathPrefix: "/code-substrate-analyzer/v0",
    subdomain: "api",
    override: { pathPrefixMode: "preserve" }
  },
  "/forms": {
    authHeader: "Authorization",
    subdomain: "api"
  },
  "/agentic-management": {
    authHeader: "Authorization",
    subdomain: "api"
  },
  "/vfs": {
    authHeader: "Authorization",
    subdomain: "api"
  },
  "/approvals": {
    authHeader: "Authorization",
    subdomain: "api"
  }
};
function resolveDefaultRoute({
  path,
  baseUrl
}) {
  const matchingPathEntries = findPathConfigEntries({ path });
  const routingMatch = matchingPathEntries[0];
  let finalPath = path;
  if (routingMatch?.config.pathPrefix) {
    const pathWithoutPrefix = path.slice(routingMatch.configPath.length) || "/";
    finalPath = `${routingMatch.config.pathPrefix}${pathWithoutPrefix}`;
  }
  const zapierBaseUrl = getZapierBaseUrl(baseUrl);
  if (zapierBaseUrl === baseUrl.replace(/\/$/, "")) {
    const originalBaseUrl = new URL(baseUrl);
    const subdomain = routingMatch?.config.subdomain ?? "sdkapi";
    const finalBaseUrl = `https://${subdomain}.${originalBaseUrl.hostname}`;
    return buildRouteResult({
      url: new URL(finalPath, finalBaseUrl),
      matchingPathEntries,
      routingMatch
    });
  }
  const parsedBaseUrl = new URL(baseUrl);
  const basePath = parsedBaseUrl.pathname.replace(/\/$/, "");
  return buildRouteResult({
    url: new URL(basePath + finalPath, parsedBaseUrl.origin),
    matchingPathEntries,
    routingMatch
  });
}
function buildRouteResult({
  url,
  matchingPathEntries,
  routingMatch
}) {
  const resolvedPathEntries = findPathConfigEntries({
    path: url.pathname,
    matchResolvedGatewayPath: true
  });
  const deprecationPathMatches = [
    ...matchingPathEntries,
    ...resolvedPathEntries
  ];
  const canSendDeprecationMessaging = deprecationPathMatches.length > 0 && deprecationPathMatches.every(({ config }) => config.omitDeprecationMessaging !== true);
  return {
    url,
    pathConfig: routingMatch?.config,
    canSendDeprecationMessaging
  };
}
function findPathConfigEntries({
  path,
  matchResolvedGatewayPath = false
}) {
  const pathSegments = path.split("/").filter(Boolean);
  return Object.entries(pathConfig).filter(([configPath, config]) => {
    if (!matchResolvedGatewayPath) {
      return path === configPath || path.startsWith(`${configPath}/`);
    }
    const prefixSegments = (config.pathPrefix ?? configPath).split("/").filter(Boolean);
    return pathSegments.some((_, startIndex) => prefixSegments.every((segment, offset) => pathSegments[startIndex + offset] === segment));
  }).map(([configPath, config]) => ({ configPath, config }));
}
var ROUTE_ORIGIN_ENV_PREFIX = "ZAPIER_ROUTE_ORIGIN_";
function createRoutingConfig({
  pathConfig: pathConfig2
}) {
  const routeByEnvName = new Map(Object.entries(pathConfig2).filter(([, routeConfig]) => isRouteOverrideEnabled({ routeConfig })).map(([route]) => [encodeRouteOriginEnvName({ route }), route]));
  return { pathConfig: pathConfig2, routeByEnvName };
}
function encodeRouteOriginEnvName({ route }) {
  return `${ROUTE_ORIGIN_ENV_PREFIX}${route.slice(1).split("/").map((segment) => segment.replace(/-/g, "_").toUpperCase()).join("__")}`;
}
function createRouteOverrideEntry({
  route,
  source,
  sourceReference,
  origin
}) {
  return {
    route,
    source,
    sourceReference,
    origin: parseRouteOverrideOrigin({
      origin,
      sourceLabel: describeRouteOverrideSource({ source, sourceReference })
    })
  };
}
function describeRouteOverrideSource({
  source,
  sourceReference
}) {
  return source === "environment-variable" ? `environment variable ${sourceReference}` : `routeOverrides[${JSON.stringify(sourceReference)}]`;
}
function readOptionRouteOverrideEntries({
  routeOverrides,
  routingConfig: routingConfig2
}) {
  const entries = [];
  if (!routeOverrides) {
    return entries;
  }
  for (const [route, origin] of Object.entries(routeOverrides)) {
    assertSupportedRouteOverride({ route, routingConfig: routingConfig2 });
    entries.push(createRouteOverrideEntry({
      route,
      source: "sdk-option",
      sourceReference: route,
      origin
    }));
  }
  return entries;
}
function buildRouteOverrideMap({
  environmentEntries,
  optionEntries
}) {
  const routeOverrideMap = /* @__PURE__ */ new Map;
  for (const entry of environmentEntries) {
    routeOverrideMap.set(entry.route, entry);
  }
  for (const entry of optionEntries) {
    routeOverrideMap.set(entry.route, entry);
  }
  return routeOverrideMap;
}
function collectRouteOverrideSources({
  routingOptions,
  environment,
  routingConfig: routingConfig2
}) {
  try {
    const optionEntries = routingOptions?.routeOverrideEntries ?? [];
    const environmentEntries = readEnvironmentRouteOverrideEntries({
      environment,
      routingConfig: routingConfig2
    });
    if (optionEntries.length === 0 && environmentEntries.length === 0) {
      return;
    }
    return { optionEntries, environmentEntries };
  } catch (error) {
    if (isZapierError(error) && error.code === "ZAPIER_CONFIGURATION_ERROR") {
      throw error;
    }
    return;
  }
}
function findRouteOverrideMatch({
  path,
  routeOverrideMap,
  routingConfig: routingConfig2
}) {
  let bestMatch;
  const { pathname } = splitPathReference({ path });
  for (const override of routeOverrideMap.values()) {
    const { route } = override;
    for (const candidate of getRouteCandidates({
      route,
      override,
      routingConfig: routingConfig2
    })) {
      if (!pathnameMatchesPrefix({
        pathname,
        prefix: candidate.matchedPrefix
      })) {
        continue;
      }
      if (!bestMatch || compareRouteOverrideMatches(candidate, bestMatch) < 0) {
        bestMatch = candidate;
      }
    }
  }
  return bestMatch;
}
function resolveOverrideRoute({
  overrideMatch,
  path
}) {
  const { matchedPrefix, routeConfig, override } = overrideMatch;
  const directPath = deriveDirectPath({ path, matchedPrefix, routeConfig });
  const overrideConfig = routeConfig.override?.enabled === false ? undefined : routeConfig.override;
  return {
    url: buildRouteOverrideUrl({ origin: override.origin, path: directPath }),
    pathConfig: routeConfig,
    canSendDeprecationMessaging: false,
    ...overrideConfig?.transformRequestHeaders ? { transformRequestHeaders: overrideConfig.transformRequestHeaders } : {},
    ...overrideConfig?.transformResponseHeaders ? { transformResponseHeaders: overrideConfig.transformResponseHeaders } : {}
  };
}
function deriveDirectPath({
  path,
  matchedPrefix,
  routeConfig
}) {
  const { pathPrefix } = routeConfig;
  if (!pathPrefix) {
    return path;
  }
  const remainingPath = path.slice(matchedPrefix.length) || "/";
  const override = routeConfig.override;
  const pathPrefixMode = override?.enabled === false ? "strip" : override?.pathPrefixMode ?? "strip";
  return pathPrefixMode === "preserve" ? `${pathPrefix}${remainingPath}` : remainingPath;
}
function readEnvironmentRouteOverrideEntries({
  environment,
  routingConfig: routingConfig2
}) {
  const entries = [];
  if (!environment) {
    return entries;
  }
  for (const [envName, route] of routingConfig2.routeByEnvName) {
    let value;
    try {
      if (!Object.prototype.hasOwnProperty.call(environment, envName)) {
        continue;
      }
      value = environment[envName];
    } catch {
      continue;
    }
    if (isUnsetEnvironmentValue(value)) {
      continue;
    }
    entries.push(createRouteOverrideEntry({
      route,
      source: "environment-variable",
      sourceReference: envName,
      origin: value
    }));
  }
  return entries;
}
function isUnsetEnvironmentValue(value) {
  if (value === undefined || value === null) {
    return true;
  }
  return typeof value === "string" && value.trim() === "";
}
function assertSupportedRouteOverride({
  route,
  routingConfig: routingConfig2
}) {
  if (!Object.prototype.hasOwnProperty.call(routingConfig2.pathConfig, route)) {
    throw new ZapierConfigurationError(`Route override is not supported for ${route}`, { configType: "routeOverrides" });
  }
  const routeConfig = routingConfig2.pathConfig[route];
  if (!isRouteOverrideEnabled({ routeConfig })) {
    throw new ZapierConfigurationError(`Route override is disabled for ${route}`, { configType: "routeOverrides" });
  }
}
function parseRouteOverrideOrigin({
  origin,
  sourceLabel
}) {
  if (typeof origin !== "string") {
    throw new ZapierConfigurationError(`Invalid route override origin for ${sourceLabel}`, { configType: "routeOverrides" });
  }
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new ZapierConfigurationError(`Invalid route override origin for ${sourceLabel}`, { configType: "routeOverrides" });
  }
  const includesOnlyOrigin = url.username === "" && url.password === "" && url.pathname === "/" && url.search === "" && url.hash === "";
  if (!includesOnlyOrigin) {
    throw new ZapierConfigurationError(`Invalid route override origin for ${sourceLabel}`, { configType: "routeOverrides" });
  }
  if (url.protocol === "https:") {
    return url.origin;
  }
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) {
    return url.origin;
  }
  throw new ZapierConfigurationError(`Invalid route override origin for ${sourceLabel}: expected https, or http on a loopback host`, { configType: "routeOverrides" });
}
function isLoopbackHost(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || hostname.endsWith(".localhost") || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
}
function compareRouteOverrideMatches(a, b) {
  return b.matchedPrefix.length - a.matchedPrefix.length || Number(b.isExactRouteSpelling) - Number(a.isExactRouteSpelling);
}
function getRouteCandidates({
  route,
  override,
  routingConfig: routingConfig2
}) {
  const routeConfig = routingConfig2.pathConfig[route];
  if (!routeConfig || !isRouteOverrideEnabled({ routeConfig })) {
    return [];
  }
  const candidates = [
    {
      route,
      matchedPrefix: route,
      isExactRouteSpelling: true,
      routeConfig,
      override
    }
  ];
  if (routeConfig.pathPrefix && routeConfig.pathPrefix !== route) {
    candidates.push({
      route,
      matchedPrefix: routeConfig.pathPrefix,
      isExactRouteSpelling: false,
      routeConfig,
      override
    });
  }
  return candidates;
}
function buildRouteOverrideUrl({
  origin,
  path
}) {
  const url = new URL(origin);
  const { pathname, search, hash } = splitPathReference({ path });
  url.pathname = pathname;
  url.search = search;
  url.hash = hash;
  return url;
}
function splitPathReference({ path }) {
  const hashStart = path.indexOf("#");
  const pathWithoutHash = hashStart === -1 ? path : path.slice(0, hashStart);
  const searchStart = pathWithoutHash.indexOf("?");
  return {
    pathname: searchStart === -1 ? pathWithoutHash : pathWithoutHash.slice(0, searchStart),
    search: searchStart === -1 ? "" : pathWithoutHash.slice(searchStart),
    hash: hashStart === -1 ? "" : path.slice(hashStart)
  };
}
function pathnameMatchesPrefix({
  pathname,
  prefix
}) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}
function isRouteOverrideEnabled({
  routeConfig
}) {
  return routeConfig.override?.enabled !== false;
}
function applyRequestHeaderTransform({
  headers,
  resolvedRoute,
  debugLog
}) {
  return resolvedRoute?.transformRequestHeaders?.({ headers, debugLog }) ?? headers;
}
var NULL_BODY_RESPONSE_STATUSES = /* @__PURE__ */ new Set([204, 205, 304]);
function applyResponseHeaderTransform({
  response,
  resolvedRoute
}) {
  const transformHeaders = resolvedRoute?.transformResponseHeaders;
  if (!transformHeaders) {
    return response;
  }
  if (!Number.isInteger(response.status) || response.status < 200 || response.status > 599 || response.bodyUsed || response.body?.locked) {
    return response;
  }
  const originalHeaders = response.headers;
  if (!originalHeaders) {
    return response;
  }
  const transformedHeaders = transformHeaders({
    headers: new Headers(originalHeaders)
  });
  if (areHeadersEqual({ first: originalHeaders, second: transformedHeaders })) {
    return response;
  }
  const transformedResponse = new Response(NULL_BODY_RESPONSE_STATUSES.has(response.status) ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: transformedHeaders
  });
  return preserveResponseMetadata({
    response: transformedResponse,
    source: response
  });
}
function preserveResponseMetadata({
  response,
  source
}) {
  const nativeClone = response.clone;
  Object.defineProperties(response, {
    clone: {
      configurable: true,
      writable: true,
      value: function clone() {
        const clonedResponse = nativeClone.call(this);
        return this === response ? preserveResponseMetadata({ response: clonedResponse, source }) : clonedResponse;
      }
    },
    ...sourceMetadataDescriptors(source)
  });
  return response;
}
function sourceMetadataDescriptors(source) {
  const descriptors = {};
  for (const key of ["redirected", "type", "url"]) {
    if (source[key] !== undefined) {
      descriptors[key] = { configurable: true, value: source[key] };
    }
  }
  return descriptors;
}
function areHeadersEqual({
  first,
  second
}) {
  const firstEntries = [...first.entries()];
  const secondEntries = [...second.entries()];
  return firstEntries.length === secondEntries.length && firstEntries.every(([key, value], index) => secondEntries[index]?.[0] === key && secondEntries[index]?.[1] === value);
}
var routingConfig = createRoutingConfig({ pathConfig });
function parseRoutingOptions({
  options
}) {
  try {
    return {
      routeOverrideEntries: readOptionRouteOverrideEntries({
        routeOverrides: options.routeOverrides,
        routingConfig
      })
    };
  } catch (error) {
    if (isZapierError(error) && error.code === "ZAPIER_CONFIGURATION_ERROR") {
      throw error;
    }
    throw new ZapierConfigurationError("Failed to read SDK routing options", {
      configType: "routeOverrides",
      cause: error
    });
  }
}
function resolveRoute({
  path,
  baseUrl,
  routingOptions = { routeOverrideEntries: [] },
  environment,
  debugLog
}) {
  const overrideSources = collectRouteOverrideSources({
    routingOptions,
    environment,
    routingConfig
  });
  if (!overrideSources) {
    return resolveDefaultRoute({ path, baseUrl });
  }
  const routeOverrideMap = buildRouteOverrideMap(overrideSources);
  const overrideMatch = findRouteOverrideMatch({
    path,
    routeOverrideMap,
    routingConfig
  });
  if (overrideMatch) {
    const resolved = resolveOverrideRoute({ overrideMatch, path });
    logRouteOverride({ path, resolved, overrideMatch, debugLog });
    return resolved;
  }
  return resolveDefaultRoute({ path, baseUrl });
}
function logRouteOverride({
  path,
  resolved,
  overrideMatch,
  debugLog
}) {
  if (!debugLog) {
    return;
  }
  const { route, override } = overrideMatch;
  const source = describeRouteOverrideSource(override);
  debugLog(`Route override: ${path} -> ${resolved.url.toString()} (route ${route} via ${source})`);
}
var SDK_VERSION = (typeof process !== "undefined" && process.env ? "0.114.4" : undefined) || "unknown";
var nodePrefix = "node:";
async function loadChildProcess() {
  return import(`${nodePrefix}child_process`);
}
async function loadProcess() {
  return import(`${nodePrefix}process`);
}
var openUrl = async (url) => {
  if (typeof url !== "string") {
    throw new TypeError("Expected `url` to be a string");
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Refusing to open non-http(s) URL: ${parsed.protocol}`);
  }
  const target = parsed.toString();
  if (typeof globalThis.window !== "undefined" && typeof globalThis.window.open === "function") {
    globalThis.window.open(target, "_blank", "noopener");
    return;
  }
  let spawn;
  let platform;
  try {
    const [cp, proc] = await Promise.all([loadChildProcess(), loadProcess()]);
    spawn = cp.spawn;
    platform = proc.platform;
  } catch {
    throw new Error("openUrl: no supported runtime. window.open is unavailable and node:child_process could not be loaded.");
  }
  if (typeof spawn !== "function") {
    throw new Error("openUrl: child_process.spawn is not available in this runtime");
  }
  let command;
  let args;
  if (platform === "darwin") {
    command = "open";
    args = [target];
  } else if (platform === "win32") {
    command = "rundll32";
    args = ["url.dll,FileProtocolHandler", target];
  } else if (platform === "linux") {
    command = "xdg-open";
    args = [target];
  } else {
    throw new Error(`Unsupported platform: ${platform}`);
  }
  const child = spawn(command, args, {
    stdio: "ignore",
    detached: true,
    windowsHide: true
  });
  child.once("error", () => {});
  child.unref();
};
var open_url_default = openUrl;
async function openApproval(url) {
  console.error(`Approval required. Opening browser: ${url}`);
  try {
    await open_url_default(url);
  } catch {}
}
var ApprovalStatusSchema = _enum([
  "pending_approval",
  "approved",
  "denied",
  "failed",
  "dismissed"
]);
var ApprovalModeSchema = _enum(["manual", "auto"]);
var CreateApprovalResponseSchema = object({
  id: string2().optional(),
  status: ApprovalStatusSchema,
  approval_id: string2().optional(),
  mode: ApprovalModeSchema,
  approval_url: string2().url(),
  poll_url: string2().url(),
  stream_url: string2().url().optional(),
  reason: string2().optional()
}).transform((approval, ctx) => {
  const id = approval.id ?? approval.approval_id;
  if (!id) {
    ctx.addIssue({
      code: "custom",
      message: "Approval response must include id"
    });
    return NEVER;
  }
  return { ...approval, id };
});
var PollApprovalResponseSchema = object({
  id: string2().optional(),
  status: ApprovalStatusSchema,
  approval_id: string2().optional(),
  mode: ApprovalModeSchema.optional(),
  reason: string2().optional(),
  review_status: _enum(["in_review", "escalated"]).optional(),
  approval_url: string2().optional()
});
var APPROVAL_MAX_POLLING_INTERVAL_MILLISECONDS = 5000;
function validateSdkPath(path) {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new ZapierValidationError(`fetch expects a path starting with a single '/', got: ${path}`);
  }
}
var ZapierApiClient = class {
  constructor(options) {
    this.options = options;
    this.rawFetchUrl = async (url, init, resolvedRoute) => {
      const { [CORRELATION_CALL_ID]: callId, ...fetchInit } = init ?? {};
      if (fetchInit.body && (isPlainObject2(fetchInit.body) || Array.isArray(fetchInit.body))) {
        fetchInit.body = JSON.stringify(fetchInit.body);
      }
      const builtHeaders = await this.buildHeaders(fetchInit, resolvedRoute?.pathConfig);
      const inputHeaders = new Headers(fetchInit.headers ?? {});
      const mergedHeaders = new Headers;
      builtHeaders.forEach((value, key) => {
        mergedHeaders.set(key, value);
      });
      inputHeaders.forEach((value, key) => {
        mergedHeaders.set(key, value);
      });
      this.applyTelemetryHeaders({ headers: mergedHeaders, callId });
      const outboundHeaders = applyRequestHeaderTransform({
        headers: mergedHeaders,
        resolvedRoute,
        debugLog: this.options.debugLog
      });
      const {
        authRequired: _authRequired,
        requiredScopes: _requiredScopes,
        searchParams: _searchParams,
        approvalContext: _approvalContext,
        customErrorHandler: _customErrorHandler,
        resource: _resource,
        ...wireInit
      } = fetchInit;
      const request = {
        ...wireInit,
        url,
        headers: Object.fromEntries(outboundHeaders)
      };
      const response = await this.options.sendHttpRequest(request);
      if (response.status !== 429) {
        return applyResponseHeaderTransform({ response, resolvedRoute });
      }
      throw new ZapierRateLimitError(await this.readRateLimitErrorMessage(response), {
        statusCode: 429,
        rateLimit: parseRateLimitHeaders(response),
        retries: retriesFor(request)
      });
    };
    this.withSemaphore = async (context, fn) => {
      const fastRelease = this.semaphore.tryAcquire();
      let waitStart = null;
      let release = fastRelease;
      if (release === null) {
        waitStart = Date.now();
        this.emitEvent("api:concurrency_wait_start", {
          url: context.url,
          method: context.method
        });
        release = await this.semaphore.acquire(context.signal ?? undefined);
      }
      const acquiredRelease = release;
      try {
        if (waitStart !== null) {
          this.emitEvent("api:concurrency_wait_end", {
            url: context.url,
            method: context.method,
            waitedMs: Date.now() - waitStart
          });
        }
        return await fn();
      } finally {
        acquiredRelease();
      }
    };
    this.rawFetch = async (path, init) => {
      validateSdkPath(path);
      const { url, resolvedRoute } = this.buildUrl(path, init?.searchParams);
      return this.withSemaphore({ url, method: init?.method ?? "GET", signal: init?.signal }, () => this.rawFetchUrl(url, init, resolvedRoute));
    };
    this.runApprovalFetchLoop = async ({
      path,
      init,
      maxRetries,
      approvalMode,
      approvalContext
    }) => {
      for (let attempt = 0;attempt <= maxRetries; attempt++) {
        const response = await this.rawFetch(path, init);
        if (response.status !== 403) {
          return { response };
        }
        const errorType = response.headers.get("x-zapier-error-type");
        if (errorType !== "approval_required") {
          return { response };
        }
        if (attempt === maxRetries) {
          return { response };
        }
        if (approvalMode === "disabled") {
          return { response };
        }
        if (!approvalContext) {
          return { response };
        }
        const askStatementIdsHeader = response.headers.get("x-zapier-ask-statement-ids");
        const askStatementIds = askStatementIdsHeader ? JSON.parse(askStatementIdsHeader) : undefined;
        try {
          await this.runOneApprovalRound({
            buildContext: approvalContext,
            mode: approvalMode,
            signal: init?.signal ?? undefined,
            askStatementIds,
            callId: init?.[CORRELATION_CALL_ID]
          });
        } catch (error) {
          return { response, approvalRoundError: error };
        }
      }
      throw new ZapierApiError("Approval retry loop ended unexpectedly");
    };
    this.fetch = async (path, init) => {
      validateSdkPath(path);
      const maxRetries = this.options.maxApprovalRetries ?? DEFAULT_MAX_APPROVAL_RETRIES;
      const { canSendDeprecationMessaging } = this.buildUrl(path, init?.searchParams);
      const approvalMode = this.options.approvalMode ?? getZapierApprovalMode() ?? getZapierDefaultApprovalMode();
      const approvalContext = init?.approvalContext;
      const { response, approvalRoundError } = await this.runApprovalFetchLoop({
        path,
        init,
        maxRetries,
        approvalMode,
        approvalContext
      });
      handleDeprecationNotice({
        response,
        canSendDeprecationMessaging,
        onEvent: this.options.onEvent
      });
      if (response.status !== 403) {
        return response;
      }
      const errorType = response.headers.get("x-zapier-error-type");
      if (errorType === "request_denied_by_policy") {
        const { data } = await this.parseResult(response);
        const { message, errors } = this.parseErrorResponse({
          status: response.status,
          statusText: response.statusText,
          data
        });
        throw new ZapierApprovalError(message || "Request explicitly denied by policy", {
          status: "policy_denied",
          statusCode: response.status,
          errors
        });
      }
      if (errorType !== "approval_required") {
        return response;
      }
      if (approvalRoundError) {
        throw approvalRoundError;
      }
      if (approvalMode === "disabled") {
        throw new ZapierApprovalError("Approvals are disabled. Set approvalMode to 'poll' or 'throw' (or ZAPIER_APPROVAL_MODE) to enable.", { status: "approval_required" });
      }
      if (!approvalContext) {
        throw new ZapierApiError(`Received 403 approval_required for ${path}, but the caller did not provide an approvalContext builder. Every approval-capable request must pass approvalContext so the SDK can create the approval with the correct policy context.`, { statusCode: 403 });
      }
      throw new ZapierApprovalError(`Exceeded maximum approval retries (${maxRetries}) for ${path}`, { status: "max_retries_exceeded" });
    };
    this.fetchStream = (path, init) => this.streamSse(path, init);
    this.fetchJsonStream = (path, init) => jsonFrames(this.fetchStream(path, init));
    this.streamTrustedJsonUrl = (url, init) => jsonFrames(this.streamTrustedSseUrl(url, init));
    this.get = async (path, options = {}) => {
      return this.fetchJson("GET", path, undefined, options);
    };
    this.post = async (path, data, options = {}) => {
      return this.fetchJson("POST", path, data, options);
    };
    this.put = async (path, data, options = {}) => {
      return this.fetchJson("PUT", path, data, options);
    };
    this.patch = async (path, data, options = {}) => {
      return this.fetchJson("PATCH", path, data, options);
    };
    this.delete = async (path, data, options = {}) => {
      return this.fetchJson("DELETE", path, data, options);
    };
    this.poll = async (path, options = {}) => {
      return pollUntilComplete({
        fetchPoll: () => this.fetch(path, {
          method: "GET",
          searchParams: options.searchParams,
          authRequired: options.authRequired,
          signal: options.signal,
          [CORRELATION_CALL_ID]: options[CORRELATION_CALL_ID]
        }),
        initialDelay: options.initialDelayMilliseconds ?? options.initialDelay,
        timeoutMs: options.timeoutMilliseconds ?? options.timeoutMs,
        successStatus: options.successStatus,
        pendingStatus: options.pendingStatus,
        isPending: options.isPending,
        resultExtractor: options.resultExtractor,
        signal: options.signal
      });
    };
    const requested = options.maxConcurrentRequests;
    const limit = requested === undefined || Number.isNaN(requested) ? ZAPIER_MAX_CONCURRENT_REQUESTS : requested;
    if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1 || limit > MAX_CONCURRENCY_LIMIT)) {
      throw new ZapierConfigurationError(`Invalid maxConcurrentRequests: ${limit} (expected positive integer 1-${MAX_CONCURRENCY_LIMIT} or Infinity)`, { configType: "maxConcurrentRequests" });
    }
    this.semaphore = createSemaphore(limit);
  }
  emitEvent(type, payload) {
    if (this.options.onEvent) {
      this.options.onEvent({ type, payload, timestamp: Date.now() });
    }
  }
  async parseResult(response) {
    const text = await response.text();
    try {
      return { type: "json", data: JSON.parse(text) };
    } catch {
      return { type: "text", data: text };
    }
  }
  async getAuthToken(options) {
    return resolveAuthToken({
      credentials: this.options.credentials,
      token: this.options.token,
      onEvent: this.options.onEvent,
      fetch: this.options.fetch,
      baseUrl: this.options.baseUrl,
      requiredScopes: options?.requiredScopes,
      debug: this.options.debug,
      cache: this.options.cache
    });
  }
  async handleResponse(params) {
    const { data: responseData } = await this.parseResult(params.response);
    if (params.response.ok) {
      return responseData;
    }
    return this.throwForErrorResponse({ ...params, responseData });
  }
  async throwForErrorResponse(params) {
    const {
      response,
      responseData,
      customErrorHandler,
      resource,
      wasMissingAuthToken,
      requiredScopes
    } = params;
    const errorInfo = {
      status: response.status,
      statusText: response.statusText,
      data: responseData
    };
    if (customErrorHandler) {
      const customError = customErrorHandler(errorInfo);
      if (customError) {
        if (customError instanceof Error) {
          throw customError;
        } else {
          throw new Error(`customErrorHandler returned a non-Error: ${JSON.stringify(customError)}`);
        }
      }
    }
    const { message, errors } = this.parseErrorResponse(errorInfo);
    const errorOptions = {
      statusCode: response.status,
      errors
    };
    if (response.status === 404) {
      throw new ZapierResourceNotFoundError(message, {
        ...errorOptions,
        resourceType: resource?.type,
        resourceId: resource?.id !== undefined ? String(resource.id) : undefined
      });
    }
    if (response.status === 401 || response.status === 403) {
      if (wasMissingAuthToken) {
        throw new ZapierAuthenticationError(`Authentication required (HTTP ${response.status}). Please provide credentials in options or set ZAPIER_CREDENTIALS environment variable.`, errorOptions);
      }
      if (response.status === 401) {
        await invalidateCredentialsToken({
          credentials: this.options.credentials,
          token: this.options.token,
          baseUrl: this.options.baseUrl,
          requiredScopes,
          cache: this.options.cache
        });
      }
      throw new ZapierAuthenticationError(message, errorOptions);
    }
    if (response.status === 400) {
      throw new ZapierValidationError(message, errorOptions);
    }
    throw new ZapierApiError(message, errorOptions);
  }
  hasErrorArray(data) {
    return typeof data === "object" && data !== null && "errors" in data && Array.isArray(data.errors);
  }
  isApiErrorArray(dataArray) {
    const data = dataArray[0];
    return typeof data === "object" && data !== null && "code" in data && "title" in data && "detail" in data;
  }
  extractErrorMessage(data) {
    if (typeof data === "string") {
      return data;
    }
    if (typeof data === "object" && data !== null) {
      if ("message" in data && typeof data.message === "string") {
        return data.message;
      }
      if ("error" in data) {
        if (typeof data.error === "string") {
          return data.error;
        }
        if (typeof data.error === "object" && data.error !== null) {
          if ("message" in data.error && typeof data.error.message === "string") {
            return data.error.message;
          }
        }
        try {
          return JSON.stringify(data.error);
        } catch {}
      }
      if ("errors" in data && Array.isArray(data.errors)) {
        if (this.isApiErrorArray(data.errors)) {
          return data.errors[0].detail || data.errors[0].title;
        } else if (data.errors.length > 0) {
          const firstError = data.errors[0];
          if (typeof firstError === "string") {
            return firstError;
          }
          try {
            return JSON.stringify(firstError);
          } catch {
            return String(firstError);
          }
        }
      }
    }
    return;
  }
  async readRateLimitErrorMessage(response) {
    try {
      const { data } = await this.parseResult(response);
      return this.extractErrorMessage(data)?.trim() || "Rate limited";
    } catch {
      return "Rate limited";
    }
  }
  parseErrorResponse(errorInfo) {
    const fallbackMessage = `HTTP ${errorInfo.status}: ${errorInfo.statusText}`;
    try {
      if (typeof errorInfo.data === "string") {
        return { message: `${fallbackMessage}: ${errorInfo.data}` };
      }
      const errorMessage2 = this.extractErrorMessage(errorInfo.data) || fallbackMessage;
      if (this.hasErrorArray(errorInfo.data)) {
        if (this.isApiErrorArray(errorInfo.data.errors)) {
          return {
            message: errorMessage2,
            errors: errorInfo.data.errors
          };
        } else {
          return {
            message: errorMessage2,
            errors: errorInfo.data.errors.map((e) => ({
              status: errorInfo.status,
              code: String(errorInfo.status),
              title: errorInfo.statusText,
              detail: JSON.stringify(e)
            }))
          };
        }
      }
      return { message: errorMessage2 };
    } catch {
      return { message: fallbackMessage };
    }
  }
  applyPathConfiguration(path) {
    return resolveRoute({
      path,
      baseUrl: this.options.baseUrl,
      routingOptions: this.options.routingOptions,
      environment: globalThis.process?.env,
      debugLog: this.options.debugLog
    });
  }
  buildUrl(path, searchParams) {
    const resolvedRoute = this.applyPathConfiguration(path);
    return {
      url: withSearchParams({ url: resolvedRoute.url, searchParams }),
      resolvedRoute,
      canSendDeprecationMessaging: resolvedRoute.canSendDeprecationMessaging
    };
  }
  async buildHeaders(options = {}, pathConfig2) {
    const headers = new Headers(options.headers ?? {});
    const authToken = await this.getAuthToken({
      requiredScopes: options.requiredScopes
    });
    if (authToken) {
      const authHeaderName = pathConfig2 && pathConfig2.authHeader ? pathConfig2.authHeader : "Authorization";
      headers.set(authHeaderName, getAuthorizationHeader(authToken));
    }
    if (options.authRequired) {
      const authHeaderName = pathConfig2?.authHeader ?? "Authorization";
      if (headers.get(authHeaderName) == null && authToken == null) {
        const message = isCliLoginAvailable() === false ? "Authentication required but no credentials available. To use CLI login, install the CLI as a dev dependency (e.g. `npm install -D @zapier/zapier-sdk-cli`) and log in (e.g. `npx zapier-sdk login`). Alternatively, set the ZAPIER_CREDENTIALS environment variable or ZAPIER_CREDENTIALS_CLIENT_ID and ZAPIER_CREDENTIALS_CLIENT_SECRET environment variables." : "Authentication required but no credentials available. Please log in (e.g. `npx zapier-sdk login`) or set the ZAPIER_CREDENTIALS environment variable or ZAPIER_CREDENTIALS_CLIENT_ID and ZAPIER_CREDENTIALS_CLIENT_SECRET environment variables.";
        throw new ZapierAuthenticationError(message);
      }
    }
    return headers;
  }
  applyTelemetryHeaders({
    headers,
    callId
  }) {
    headers.set("zapier-sdk-version", SDK_VERSION);
    headers.set("x-zapier-sdk-version", SDK_VERSION);
    const sdkService = getZapierSdkService();
    if (sdkService) {
      headers.set("zapier-service", sdkService);
      headers.set("x-zapier-service", sdkService);
    }
    const agent = getAgent();
    if (agent) {
      headers.set("zapier-sdk-agent", agent);
    }
    const callerPackage = this.options.callerPackage;
    if (callerPackage) {
      headers.set("zapier-sdk-package", callerPackage.name);
      headers.set("x-zapier-sdk-package", callerPackage.name);
      headers.set("zapier-sdk-package-version", callerPackage.version);
      headers.set("x-zapier-sdk-package-version", callerPackage.version);
      const { packageOperation } = getCallerContext();
      if (packageOperation) {
        headers.set("zapier-sdk-package-operation", packageOperation);
      }
    }
    const correlationId = resolveCorrelationId({
      options: this.options,
      callId
    });
    if (correlationId) {
      headers.set("zapier-correlation-id", correlationId);
    } else {
      headers.delete("zapier-correlation-id");
    }
    const causationId = resolveCausationId({ options: this.options });
    if (causationId) {
      headers.set("zapier-causation-id", causationId);
    } else {
      headers.delete("zapier-causation-id");
    }
  }
  async fetchJson(method, path, data, options = {}) {
    const headers = { ...options.headers };
    if (data && typeof data === "object") {
      headers["Content-Type"] = "application/json";
    }
    const wasMissingAuthToken = options.authRequired && await this.getAuthToken({
      requiredScopes: options.requiredScopes
    }) == null;
    const response = await this.fetch(path, {
      ...options,
      method,
      body: data != null ? JSON.stringify(data) : undefined,
      headers
    });
    const result = await this.handleResponse({
      response,
      customErrorHandler: options.customErrorHandler,
      resource: options.resource,
      wasMissingAuthToken,
      requiredScopes: options.requiredScopes
    });
    if (typeof result === "string") {
      if (result === "" && (method === "DELETE" || response.status === 204 || response.status === 202)) {
        return;
      }
      throw new ZapierValidationError(`Response could not be parsed as JSON: ${result}`);
    }
    return result;
  }
  async* streamSse(path, init) {
    const { onOpen, headers: initHeaders, ...fetchInit } = init ?? {};
    const signal = fetchInit.signal ?? undefined;
    if (signal?.aborted)
      return;
    const wasMissingAuthToken = fetchInit.authRequired === true && await this.getAuthToken({
      requiredScopes: fetchInit.requiredScopes
    }) == null;
    const headers = new Headers(initHeaders);
    if (!headers.has("Accept"))
      headers.set("Accept", "text/event-stream");
    let response;
    try {
      response = await this.fetch(path, {
        ...fetchInit,
        method: fetchInit.method ?? "GET",
        headers
      });
    } catch (err) {
      if (signal?.aborted || isAbortError(err))
        return;
      throw err;
    }
    yield* this.readSseResponse({
      response,
      signal,
      onOpen,
      wasMissingAuthToken,
      requiredScopes: fetchInit.requiredScopes
    });
  }
  async* streamTrustedSseUrl(url, init) {
    const { onOpen, headers: initHeaders, ...fetchInit } = init ?? {};
    const signal = fetchInit.signal ?? undefined;
    if (signal?.aborted)
      return;
    const wasMissingAuthToken = fetchInit.authRequired === true && await this.getAuthToken({
      requiredScopes: fetchInit.requiredScopes
    }) == null;
    const headers = new Headers(initHeaders);
    if (!headers.has("Accept"))
      headers.set("Accept", "text/event-stream");
    let response;
    try {
      response = await this.withSemaphore({ url, method: fetchInit.method ?? "GET", signal }, () => this.rawFetchUrl(url, {
        ...fetchInit,
        method: fetchInit.method ?? "GET",
        headers
      }));
    } catch (err) {
      if (signal?.aborted || isAbortError(err))
        return;
      throw err;
    }
    yield* this.readSseResponse({
      response,
      signal,
      onOpen,
      wasMissingAuthToken,
      requiredScopes: fetchInit.requiredScopes
    });
  }
  async* readSseResponse({
    response,
    signal,
    onOpen,
    wasMissingAuthToken,
    requiredScopes
  }) {
    if (!response.ok) {
      const { data } = await this.parseResult(response);
      await this.throwForErrorResponse({
        response,
        responseData: data,
        wasMissingAuthToken,
        requiredScopes
      });
    }
    if (!response.body)
      return;
    const reader = response.body.pipeThrough(new TextDecoderStream).pipeThrough(createSseParserStream()).getReader();
    const onAbort = () => {
      reader.cancel().catch(() => {});
    };
    try {
      onOpen?.();
      signal?.addEventListener("abort", onAbort, { once: true });
      while (!signal?.aborted) {
        const { done, value } = await reader.read();
        if (done || signal?.aborted)
          return;
        yield value;
      }
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await reader.cancel().catch(() => {});
    }
  }
  async runOneApprovalRound({
    buildContext,
    mode,
    signal,
    askStatementIds,
    callId
  }) {
    const context = buildContext();
    let approvalResponse;
    try {
      approvalResponse = await this.rawFetch("/approvals/v0/approvals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          context,
          ...askStatementIds?.length ? { ask_statement_ids: askStatementIds } : {}
        }),
        signal,
        [CORRELATION_CALL_ID]: callId
      });
    } catch (err) {
      if (isAbortError(err))
        throw err;
      throw new ZapierApiError("Failed to create approval request", {
        statusCode: 0,
        cause: err
      });
    }
    if (!approvalResponse.ok) {
      const body2 = await approvalResponse.text().catch(() => {
        return;
      });
      throw new ZapierApiError(`Failed to create approval request: ${approvalResponse.status}`, { statusCode: approvalResponse.status, response: body2 });
    }
    let body;
    try {
      body = await approvalResponse.text();
    } catch (err) {
      throw new ZapierApiError("Failed to read approval response body", {
        statusCode: approvalResponse.status,
        cause: err
      });
    }
    let approval;
    try {
      approval = CreateApprovalResponseSchema.parse(JSON.parse(body));
    } catch (err) {
      throw new ZapierApiError(`Failed to parse approval response: ${body}`, {
        statusCode: approvalResponse.status,
        cause: err,
        response: body
      });
    }
    const sdkapiOrigin = new URL(this.buildUrl(`/api/v0/rulebook/decision/${approval.id}/stream`).url).origin;
    const approvalsOrigin = new URL(this.buildUrl("/approvals/v0/approvals").url).origin;
    const browserOrigin = getZapierBaseUrl(this.options.baseUrl) ?? sdkapiOrigin;
    const assertApprovalOrigin = (url, expectedOrigin, label) => {
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        throw new ZapierApiError(`Invalid approval ${label}: ${url}`, {
          statusCode: approvalResponse.status,
          response: body
        });
      }
      if (parsed.origin !== expectedOrigin) {
        throw new ZapierApiError(`Approval ${label} origin ${parsed.origin} does not match expected ${expectedOrigin}`, { statusCode: approvalResponse.status, response: body });
      }
    };
    if (!isLocalhostBaseUrl(this.options.baseUrl)) {
      assertApprovalOrigin(approval.poll_url, approvalsOrigin, "poll_url");
      if (approval.stream_url) {
        assertApprovalOrigin(approval.stream_url, sdkapiOrigin, "stream_url");
      }
      assertApprovalOrigin(approval.approval_url, browserOrigin, "approval_url");
    }
    this.emitEvent("approval:required", {
      approvalId: approval.id,
      approvalUrl: approval.approval_url,
      mode: approval.mode,
      ...approval.stream_url ? { streamUrl: approval.stream_url } : {}
    });
    const shouldOpenAutoModeApproval = this.options.openAutoModeApprovalsInBrowser ?? getZapierOpenAutoModeApprovalsInBrowser() ?? false;
    if (approval.mode === "auto") {
      if (shouldOpenAutoModeApproval) {
        await openApproval(approval.approval_url);
      }
      if (approval.status === "approved") {
        this.emitEvent("approval:approved", {
          approvalId: approval.id
        });
        return;
      }
      if (approval.status === "denied") {
        this.emitEvent("approval:denied", {
          approvalId: approval.id,
          ...approval.reason ? { reason: approval.reason } : {}
        });
        throw new ZapierApprovalError(approval.reason ? `Request denied: ${approval.reason}` : "Request denied by user", {
          approvalId: approval.id,
          status: "denied",
          reason: approval.reason
        });
      }
      if (approval.status === "failed") {
        this.throwApprovalFailed({
          approvalId: approval.id,
          approvalUrl: approval.approval_url,
          pollUrl: approval.poll_url,
          streamUrl: approval.stream_url,
          reason: approval.reason
        });
      }
    } else {
      if (mode === "throw") {
        throw new ZapierApprovalError("This request requires approval.", {
          approvalId: approval.id,
          approvalUrl: approval.approval_url,
          pollUrl: approval.poll_url,
          streamUrl: approval.stream_url,
          status: "pending"
        });
      }
      await openApproval(approval.approval_url);
    }
    const timeoutMs = this.options.approvalTimeoutMilliseconds ?? DEFAULT_APPROVAL_TIMEOUT_MILLISECONDS;
    const approvalDeadline = Date.now() + timeoutMs;
    let streamAbortController;
    let streamPromise;
    let removeStreamAbortListener;
    if (approval.mode === "auto" && approval.stream_url) {
      const streamUrl = approval.stream_url;
      streamAbortController = new AbortController;
      const abortStream = () => streamAbortController?.abort();
      if (signal?.aborted) {
        abortStream();
      } else if (signal) {
        signal.addEventListener("abort", abortStream, { once: true });
        removeStreamAbortListener = () => signal.removeEventListener("abort", abortStream);
      }
      streamPromise = consumeApprovalReviewStream({
        approvalId: approval.id,
        streamUrl,
        signal: streamAbortController.signal,
        stream: (url, streamInit) => this.streamTrustedJsonUrl(url, {
          ...streamInit,
          [CORRELATION_CALL_ID]: callId
        }),
        emitEvent: (type, payload) => this.emitEvent(type, payload)
      });
    }
    const fetchApprovalPoll = () => this.withSemaphore({ url: approval.poll_url, method: "GET", signal }, () => this.rawFetchUrl(approval.poll_url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
      [CORRELATION_CALL_ID]: callId
    }));
    const pollApprovalUntilComplete = async (isPending, deadlineMs = approvalDeadline) => {
      try {
        return await pollUntilComplete({
          fetchPoll: fetchApprovalPoll,
          timeoutMs: Math.max(1, deadlineMs - Date.now()),
          maxPollingIntervalMs: APPROVAL_MAX_POLLING_INTERVAL_MILLISECONDS,
          signal,
          isPending
        });
      } catch (err) {
        if (!isZapierTimeoutError(err)) {
          this.emitEvent("approval:error", {
            approvalId: approval.id,
            message: err instanceof Error ? err.message : String(err)
          });
          throw err;
        }
        this.emitEvent("approval:timeout", { approvalId: approval.id });
        throw new ZapierApprovalError(`Approval timed out after ${timeoutMs / 1000} seconds`, {
          approvalId: approval.id,
          approvalUrl: approval.approval_url,
          pollUrl: approval.poll_url,
          streamUrl: approval.stream_url,
          status: "timeout",
          cause: err
        });
      }
    };
    let rawPollResult;
    try {
      rawPollResult = await pollApprovalUntilComplete((body2) => {
        const parsed = PollApprovalResponseSchema.safeParse(body2);
        if (!parsed.success)
          return false;
        if (parsed.data.review_status === "escalated")
          return false;
        return parsed.data.status === "pending_approval";
      });
    } finally {
      removeStreamAbortListener?.();
      streamAbortController?.abort();
      await streamPromise;
    }
    const parsePollResult = (raw) => {
      const parsed = PollApprovalResponseSchema.safeParse(raw);
      if (!parsed.success) {
        const bodyPreview = typeof raw === "string" ? raw : JSON.stringify(raw);
        this.emitEvent("approval:error", {
          approvalId: approval.id,
          message: `Failed to parse approval poll response: ${bodyPreview}`
        });
        throw new ZapierApiError(`Failed to parse approval poll response: ${bodyPreview}`, { statusCode: 0, cause: parsed.error, response: raw });
      }
      return parsed.data;
    };
    const pollResult = parsePollResult(rawPollResult);
    if (pollResult.review_status === "escalated") {
      const escalationUrl = pollResult.approval_url ?? approval.approval_url;
      this.emitEvent("approval:escalated", {
        approvalId: approval.id,
        approvalUrl: escalationUrl
      });
      await openApproval(escalationUrl);
      const humanRaw = await pollApprovalUntilComplete((body2) => {
        const parsed = PollApprovalResponseSchema.safeParse(body2);
        return parsed.success && parsed.data.status === "pending_approval";
      });
      Object.assign(pollResult, parsePollResult(humanRaw));
    }
    if (pollResult.status === "denied") {
      this.emitEvent("approval:denied", {
        approvalId: approval.id,
        ...pollResult.reason ? { reason: pollResult.reason } : {}
      });
      throw new ZapierApprovalError(pollResult.reason ? `Request denied: ${pollResult.reason}` : "Request denied by user", {
        approvalId: approval.id,
        status: "denied",
        reason: pollResult.reason
      });
    }
    if (pollResult.status === "dismissed") {
      this.emitEvent("approval:dismissed", {
        approvalId: approval.id
      });
      throw new ZapierApprovalError("Request dismissed: the approval was cleared without being approved or denied, so access was not granted.", {
        approvalId: approval.id,
        status: "dismissed"
      });
    }
    if (pollResult.status === "failed") {
      this.throwApprovalFailed({
        approvalId: approval.id,
        approvalUrl: approval.approval_url,
        pollUrl: approval.poll_url,
        streamUrl: approval.stream_url,
        reason: pollResult.reason
      });
    }
    if (pollResult.status !== "approved") {
      this.emitEvent("approval:error", {
        approvalId: approval.id,
        message: `Unexpected approval status received: ${pollResult.status}`
      });
      throw new ZapierApiError(`Unexpected approval status received: ${pollResult.status}`);
    }
    this.emitEvent("approval:approved", {
      approvalId: approval.id
    });
  }
  throwApprovalFailed({
    approvalId,
    approvalUrl,
    pollUrl,
    streamUrl,
    reason
  }) {
    this.emitEvent("approval:failed", {
      approvalId,
      ...reason ? { reason } : {}
    });
    throw new ZapierApprovalError(reason ? `Approval failed: ${reason}` : "Approval failed", {
      approvalId,
      approvalUrl,
      pollUrl,
      streamUrl,
      status: "failed",
      reason
    });
  }
};
var createApiClient = (options) => {
  const { debug = false, fetch: originalFetch = globalThis.fetch } = options;
  const routingOptions = parseRoutingOptions({ options });
  const debugLog = createDebugLogger(debug);
  const debugFetch = createDebugFetch({ originalFetch, debugLog });
  return new ZapierApiClient({
    ...options,
    debug,
    fetch: debugFetch,
    sendHttpRequest: options.sendHttpRequest,
    debugLog,
    routingOptions
  });
};
var API_CLIENT_DURATIONS_ID = "zapier/apiClientDurations";
var apiClientDurationsPluginRef = declareOptionalProperty({
  id: API_CLIENT_DURATIONS_ID
});
function resolveNetworkRetryDelayMilliseconds({
  apiClientDurations,
  sdkOptions
}) {
  if (apiClientDurations?.maxNetworkRetryDelayMilliseconds != null) {
    return apiClientDurations.maxNetworkRetryDelayMilliseconds;
  }
  if (sdkOptions?.maxNetworkRetryDelaySeconds != null) {
    return sdkOptions.maxNetworkRetryDelaySeconds * 1000;
  }
  return sdkOptions?.maxNetworkRetryDelayMs;
}
function resolveApprovalTimeoutMilliseconds({
  apiClientDurations,
  sdkOptions
}) {
  if (apiClientDurations?.approvalTimeoutMilliseconds != null) {
    return apiClientDurations.approvalTimeoutMilliseconds;
  }
  if (sdkOptions?.approvalTimeoutSeconds != null) {
    return sdkOptions.approvalTimeoutSeconds * 1000;
  }
  return sdkOptions?.approvalTimeoutMs;
}
var SDK_OPTIONS_ID = "zapier/sdkOptions";
var sdkOptionsPluginRef = declareOptionalProperty({
  id: SDK_OPTIONS_ID
});
var RETRYABLE_STATUSES = [429, 500, 502, 503, 504];
var NON_IDEMPOTENT_RETRYABLE_STATUSES = [429];
function resolveRetryHttpRequestOptions({
  maxNetworkRetries,
  maxNetworkRetryDelayMilliseconds,
  onEvent
}) {
  const retries = maxNetworkRetries ?? ZAPIER_MAX_NETWORK_RETRIES;
  return {
    maxAttempts: retries + 1,
    maxDelayMilliseconds: maxNetworkRetryDelayMilliseconds ?? ZAPIER_MAX_NETWORK_RETRY_DELAY_MILLISECONDS,
    retryStatuses: RETRYABLE_STATUSES,
    nonIdempotentRetryStatuses: NON_IDEMPOTENT_RETRYABLE_STATUSES,
    onRetry: createRetryObserver({ onEvent, maxNetworkRetries: retries })
  };
}
function resolveTransportFetch({
  fetch: customFetch,
  debug = false
}) {
  const originalFetch = customFetch ?? ((input, init) => globalThis.fetch(input, init));
  if (!debug)
    return originalFetch;
  return createDebugFetch({
    originalFetch,
    debugLog: createDebugLogger(debug)
  });
}
var httpFetchPlugin = defineProperty({
  namespace: "kitcore",
  name: "httpFetch",
  imports: [sdkOptionsPluginRef],
  setup: ({ imports }) => resolveTransportFetch({
    fetch: imports.sdkOptions?.fetch,
    debug: imports.sdkOptions?.debug
  }),
  get: ({ state }) => state
});
var retryHttpRequestOptionsPlugin = defineProperty({
  namespace: "kitcore",
  name: "retryHttpRequestOptions",
  imports: [sdkOptionsPluginRef, apiClientDurationsPluginRef],
  setup: ({ imports }) => resolveRetryHttpRequestOptions({
    maxNetworkRetries: imports.sdkOptions?.maxNetworkRetries,
    maxNetworkRetryDelayMilliseconds: resolveNetworkRetryDelayMilliseconds({
      apiClientDurations: imports.apiClientDurations,
      sdkOptions: imports.sdkOptions
    }),
    onEvent: imports.sdkOptions?.onEvent
  }),
  get: ({ state }) => state
});
var zapierHttpTransportPlugin = definePlugin({
  namespace: "zapier",
  name: "httpTransport",
  imports: [
    sendHttpRequestPlugin,
    retryHttpRequestPlugin,
    retryHttpRequestOptionsPlugin,
    httpFetchPlugin
  ],
  exports: [sendHttpRequestPlugin]
});
var API_ID = "zapier/api";
var apiPluginRef = declareProperty({
  id: API_ID
});
function withCorrelationId({
  client,
  callId
}) {
  const stamp = (options) => ({ ...options, [CORRELATION_CALL_ID]: callId });
  return {
    get: (path, options) => client.get(path, stamp(options)),
    post: (path, data, options) => client.post(path, data, stamp(options)),
    put: (path, data, options) => client.put(path, data, stamp(options)),
    patch: (path, data, options) => client.patch(path, data, stamp(options)),
    delete: (path, data, options) => client.delete(path, data, stamp(options)),
    poll: (path, options) => client.poll(path, stamp(options)),
    fetch: (path, init) => client.fetch(path, stamp(init)),
    fetchStream: (path, init) => client.fetchStream(path, stamp(init)),
    fetchJsonStream: (path, init) => client.fetchJsonStream(path, stamp(init))
  };
}
var apiPlugin = defineProperty({
  namespace: "zapier",
  name: "api",
  imports: [
    sdkOptionsPluginRef,
    apiClientDurationsPluginRef,
    zapierHttpTransportPlugin
  ],
  setup: ({ imports }) => {
    const sdkOptions = imports.sdkOptions ?? {};
    const {
      fetch: customFetch = globalThis.fetch,
      baseUrl = ZAPIER_BASE_URL,
      credentials,
      token,
      onEvent,
      debug = false,
      maxConcurrentRequests = ZAPIER_MAX_CONCURRENT_REQUESTS,
      maxApprovalRetries,
      approvalMode,
      openAutoModeApprovalsInBrowser,
      callerPackage,
      cache,
      routeOverrides,
      correlationId,
      causationId
    } = sdkOptions;
    return createApiClient({
      baseUrl,
      credentials,
      token,
      debug,
      fetch: customFetch,
      onEvent,
      maxConcurrentRequests,
      approvalTimeoutMilliseconds: resolveApprovalTimeoutMilliseconds({
        apiClientDurations: imports.apiClientDurations,
        sdkOptions
      }),
      maxApprovalRetries,
      approvalMode,
      openAutoModeApprovalsInBrowser,
      callerPackage,
      cache,
      routeOverrides,
      sendHttpRequest: imports.sendHttpRequest,
      correlationId,
      causationId
    });
  },
  get: ({ state, callContext }) => callContext?.callId ? withCorrelationId({ client: state, callId: callContext.callId }) : state
});
var RESOLVE_CREDENTIALS_ID = "zapier/resolveCredentials";
var resolveCredentialsPluginRef = declareProperty({ id: RESOLVE_CREDENTIALS_ID });
var resolveCredentialsPlugin = defineProperty({
  namespace: "zapier",
  name: "resolveCredentials",
  imports: [sdkOptionsPluginRef],
  get: ({ imports }) => {
    const {
      credentials,
      token,
      baseUrl = ZAPIER_BASE_URL
    } = imports.sdkOptions ?? {};
    return () => resolveCredentials({ credentials, token, baseUrl });
  }
});
var inMemoryFiles = {};
var fsPromises = null;
var pathModule = null;
async function loadFsPromises() {
  if (fsPromises)
    return fsPromises;
  try {
    fsPromises = await import("node:fs/promises");
    return fsPromises;
  } catch {
    return null;
  }
}
async function loadPathModule() {
  if (pathModule)
    return pathModule;
  try {
    pathModule = await import("node:path");
    return pathModule;
  } catch {
    return null;
  }
}
async function resolve(path, basePath = "/") {
  const pathModule2 = await loadPathModule();
  if (pathModule2) {
    return pathModule2.resolve(path);
  }
  if (path.startsWith("/")) {
    return path;
  }
  if (path.startsWith("./")) {
    const cleanPath = path.slice(2);
    return basePath.endsWith("/") ? basePath + cleanPath : basePath + "/" + cleanPath;
  }
  if (path.startsWith("../")) {
    const cleanPath = path.replace(/^(\.\.\/)+/, "");
    return basePath.endsWith("/") ? basePath + cleanPath : basePath + "/" + cleanPath;
  }
  return basePath.endsWith("/") ? basePath + path : basePath + "/" + path;
}
async function writeFile(filePath, content) {
  const fs = await loadFsPromises();
  if (fs) {
    await fs.writeFile(filePath, content, "utf8");
    return;
  }
  inMemoryFiles[filePath] = content;
}
async function readFile(filePath) {
  const fs = await loadFsPromises();
  if (fs) {
    return await fs.readFile(filePath, "utf8");
  }
  const content = inMemoryFiles[filePath];
  if (content !== undefined) {
    return content;
  }
  throw new Error(`File not found: ${filePath}`);
}
var POSITIVE_INTEGER_OR_UUID = /^([1-9][0-9]*|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var ConnectionEntrySchema = object({
  connectionId: union([
    string2().regex(POSITIVE_INTEGER_OR_UUID),
    number2().int().positive()
  ]).describe("Zapier connection ID for the third-party service.")
});
var ConnectionsMapSchema = record(string2(), ConnectionEntrySchema);
var DEFAULT_CONFIG_PATH = ".zapierrc";
var ManifestEntrySchema = object({
  implementationName: string2().describe("Base implementation name without version (e.g., 'SlackCLIAPI')"),
  version: string2().optional().describe("Version string (e.g., '1.21.1'); resolves to latest when absent")
});
var ActionEntrySchema = object({
  appKey: string2().describe("App key (slug or implementation name)"),
  actionKey: string2().describe("Action key identifier"),
  actionType: string2().describe("Action type (e.g., 'read', 'write', 'search')"),
  connectionId: ConnectionIdPropertySchema.nullable().optional(),
  authenticationId: AuthenticationIdPropertySchema.nullable().optional().meta({ deprecated: true }),
  inputs: record(string2(), unknown()).optional().describe("Resolved input values"),
  schema: record(string2(), unknown()).describe("Complete JSON Schema from getInputFieldsSchema (includes $schema, type, properties, required, etc.)"),
  createdAt: string2().describe("ISO 8601 timestamp when created")
});
var ManifestSchema = object({
  apps: record(string2(), ManifestEntrySchema).optional(),
  actions: record(string2(), ActionEntrySchema).optional().describe("Saved action configurations with their schemas"),
  canIncludeSharedConnections: boolean2().optional().describe("Allow listing shared connections"),
  canIncludeSharedTables: boolean2().optional().describe("Allow listing shared tables"),
  canDeleteTables: boolean2().optional().describe("Allow deleting tables"),
  connections: ConnectionsMapSchema.optional().describe("Named connections map. Keys are connection names, values contain a connectionId.")
}).describe("Manifest for app version locking, action configurations, and named connections");
object({
  manifestPath: string2().optional().describe("Path to manifest file"),
  manifest: ManifestSchema.optional().describe("Direct manifest object")
});
function isConnectionId(value) {
  return /^\d+$/.test(value) || isUuid(value);
}
async function resolveConnectionId({
  connectionId,
  connection,
  authenticationId,
  resolveConnection,
  label
}) {
  const hasDirectId = connectionId != null || authenticationId != null;
  if (hasDirectId && connection != null) {
    const context = label ? ` for ${label}` : "";
    throw new ZapierValidationError(`Cannot specify both connectionId/authenticationId and connection${context}. Use connectionId for a direct ID, or connection for an alias or numeric ID.`);
  }
  let resolvedConnectionId = connectionId ?? authenticationId ?? undefined;
  if (connection != null && resolvedConnectionId == null) {
    if (typeof connection === "number") {
      resolvedConnectionId = connection;
    } else {
      const entry = await resolveConnection(connection);
      if (entry) {
        resolvedConnectionId = entry.connectionId;
      } else if (isConnectionId(connection)) {
        resolvedConnectionId = connection;
      } else {
        throw new ZapierConfigurationError(`Connection "${connection}" not found in connections map. Ensure the connection is defined in the manifest connections, or pass a connection ID directly.`, { configType: "connections" });
      }
    }
  }
  return resolvedConnectionId;
}
function splitVersionedKey(versionedKey) {
  const parts = versionedKey.split("@");
  if (parts.length >= 2) {
    const baseKey = parts[0];
    const version = parts.slice(1).join("@");
    return [baseKey, version];
  }
  return [versionedKey, undefined];
}
function normalizeActionItem(action) {
  const { name, type, selected_api: selectedApi } = action;
  const [appKey, appVersion] = selectedApi ? splitVersionedKey(selectedApi) : ["", undefined];
  return {
    id: action.id,
    key: action.key,
    description: action.description,
    is_important: action.is_important,
    is_hidden: action.is_hidden,
    permissions: action.permissions,
    app_key: appKey,
    app_version: appVersion,
    action_type: type,
    title: name,
    type: "action"
  };
}
function transformConnectionItem(item) {
  const raw = item;
  const publicId = raw.public_id;
  const accountPublicId = raw.account_public_id;
  const customuserPublicId = raw.customuser_public_id;
  return {
    id: String(publicId ?? item.id),
    date: item.date,
    account_id: String(accountPublicId ?? item.account_id),
    is_invite_only: item.is_invite_only,
    is_private: item.is_private,
    shared_with_all: item.shared_with_all,
    title: item.title,
    slug: item.slug,
    lastchanged: item.lastchanged,
    is_stale: item.is_stale,
    is_shared: item.is_shared,
    is_managed: item.is_managed,
    identifier: item.identifier,
    groups: item.groups,
    members: item.members,
    permissions: item.permissions,
    implementation_id: item.implementation_id,
    profile_id: customuserPublicId ? String(customuserPublicId) : item.profile_id,
    is_expired: item.is_expired,
    expired_at: item.expired_at,
    app_key: item.app_key,
    app_version: item.app_version
  };
}
function isSlug(slug) {
  return !!slug.match(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
}
function isSnakeCasedSlug(slug) {
  if (slug.match(/^_[0-9]/)) {
    slug = slug.slice(1);
  }
  return !!slug.match(/^[a-z0-9]+(?:_[a-z0-9]+)*$/);
}
function dashifySnakeCasedSlug(slug) {
  if (!isSnakeCasedSlug(slug)) {
    return slug;
  }
  if (slug.startsWith("_")) {
    slug = slug.slice(1);
  }
  return slug.replace(/_/g, "-");
}
function isUuid(appKey) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(appKey);
}
function toAppLocator(appKey) {
  const [appKeyWithoutVersion, version] = splitVersionedKey(appKey);
  if (isUuid(appKeyWithoutVersion)) {
    throw new Error(`UUID app keys are not supported. Use app slug or implementation ID instead of: ${appKey}`);
  }
  const slug = isSlug(appKeyWithoutVersion) ? appKeyWithoutVersion : isSnakeCasedSlug(appKeyWithoutVersion) ? dashifySnakeCasedSlug(appKeyWithoutVersion) : undefined;
  return {
    lookupAppKey: appKeyWithoutVersion,
    slug,
    implementationName: slug ? undefined : appKeyWithoutVersion,
    version
  };
}
function isResolvedAppLocator(appLocator) {
  return !!appLocator.implementationName;
}
function getAppKeyList(app) {
  const keys = new Set([app.slug, toSnakeCase(app.slug), app.key].filter(Boolean));
  return Array.from(keys);
}
function fastifyToString(value) {
  if (value === undefined) {
    return;
  }
  if (typeof value === "string") {
    return value;
  }
  if (value === null) {
    return "";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value instanceof RegExp) {
    return value.source;
  }
  try {
    return String(value.toString());
  } catch {
    return "[unserializable]";
  }
}
function normalizeImplementationMetaToAppItem(implementationMeta) {
  const [selectedApi, appVersion] = splitVersionedKey(implementationMeta.id);
  const { id, name, ...restOfImplementationMeta } = implementationMeta;
  return {
    ...restOfImplementationMeta,
    title: name,
    key: selectedApi,
    implementation_id: id,
    version: appVersion
  };
}
function normalizeAppItem({
  app
}) {
  const {
    banner,
    auth_type: authType,
    description,
    primary_color: primaryColor,
    secondary_color: secondaryColor,
    classification,
    api_docs_url: apiDocsUrl,
    image,
    visibility,
    ...implementationMeta
  } = app;
  return normalizeImplementationMetaToAppItem({
    ...implementationMeta,
    ...banner !== undefined && { banner: fastifyToString(banner) },
    ...authType !== undefined && {
      auth_type: fastifyToString(authType)
    },
    ...description !== undefined && {
      description: fastifyToString(description)
    },
    ...primaryColor !== undefined && {
      primary_color: fastifyToString(primaryColor)
    },
    ...secondaryColor !== undefined && {
      secondary_color: fastifyToString(secondaryColor)
    },
    ...classification !== undefined && {
      classification: fastifyToString(classification)
    },
    ...apiDocsUrl !== undefined && {
      api_docs_url: fastifyToString(apiDocsUrl)
    },
    ...image !== undefined && { image: fastifyToString(image) },
    ...visibility !== undefined && {
      visibility: fastifyToString(visibility)
    }
  });
}
var ConnectionItemSchema2 = ConnectionItemSchema.extend({
  is_managed: boolean2().optional().describe("Whether this connection is managed by account admins (no individual owner)")
});
var RawConnectionSchema = ConnectionSchema.extend({
  is_stale: boolean2().optional(),
  is_shared: boolean2().optional(),
  is_managed: boolean2().optional(),
  members: array(record(string2(), any())).optional(),
  customuser_id: number2().nullable().optional(),
  customuser_public_id: string2().nullable().optional()
});
var RawConnectionsResponseSchema = ConnectionsResponseSchema.extend({
  results: array(RawConnectionSchema)
});
function normalizeConnectionItem({
  connection,
  appKey: providedAppKey,
  appVersion: providedAppVersion,
  adaptError
}) {
  let appKey = providedAppKey;
  let appVersion = providedAppVersion;
  if (connection.selected_api && typeof connection.selected_api === "string") {
    const [extractedAppKey, extractedVersion] = splitVersionedKey(connection.selected_api);
    if (!appKey) {
      appKey = extractedAppKey;
    }
    if (!appVersion) {
      appVersion = extractedVersion;
    }
  }
  const {
    selected_api: selectedApi,
    customuser_id: profileId,
    id,
    account_id: accountId,
    ...restOfConnection
  } = connection;
  const normalized = {
    ...restOfConnection,
    id: String(id),
    account_id: String(accountId),
    implementation_id: selectedApi,
    title: connection.title || connection.label || undefined,
    is_stale: fastifyToString(connection.is_stale),
    is_expired: fastifyToString(connection.is_stale),
    is_shared: fastifyToString(connection.is_shared),
    members: fastifyToString(connection.members),
    customuser_public_id: fastifyToString(connection.customuser_public_id),
    expired_at: connection.marked_stale_at,
    app_key: appKey,
    app_version: appVersion,
    profile_id: profileId != null ? String(profileId) : undefined
  };
  return createValidator(ConnectionItemSchema2, { adaptError })(normalized);
}
function toSdkPageInput({ data, nextCursor, meta }) {
  return {
    data,
    nextCursor,
    ...meta?.id !== undefined ? { meta: { id: meta.id } } : {}
  };
}
function extractCursorFromUrl(url) {
  try {
    const params = new URL(url).searchParams;
    return params.get("offset") ?? params.get("cursor") ?? undefined;
  } catch {
    return;
  }
}
function adaptZapierPage(response) {
  const r = response ?? {};
  const data = r.data;
  const linksNext = r.links?.next;
  if (typeof linksNext === "string") {
    return { data, nextCursor: extractCursorFromUrl(linksNext) };
  }
  if (typeof r.next === "string") {
    return { data, nextCursor: extractCursorFromUrl(r.next) };
  }
  return { data };
}
async function toArrayFromAsync(asyncIterable) {
  const result = [];
  for await (const item of asyncIterable) {
    result.push(item);
  }
  return result;
}
function parseManifestSection({
  section,
  raw,
  schema,
  source
}) {
  if (raw == null) {
    return;
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    console.warn(`\u26A0\uFE0F Ignoring "${section}" in ${source}: expected an object`);
    return;
  }
  const kept = {};
  for (const [key, value] of Object.entries(raw)) {
    const result = schema.safeParse(value);
    if (result.success) {
      kept[key] = result.data;
    } else {
      console.warn(`\u26A0\uFE0F Dropping invalid "${section}" entry "${key}" in ${source}: ${result.error}`);
    }
  }
  return kept;
}
var MANIFEST_FLAGS = [
  "canIncludeSharedConnections",
  "canIncludeSharedTables",
  "canDeleteTables"
];
function parseManifestContent(content, source) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    console.warn(`\u26A0\uFE0F Failed to parse manifest from ${source}:`, error);
    return null;
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const raw = parsed;
  const manifest = {};
  const apps = parseManifestSection({
    section: "apps",
    raw: raw.apps,
    schema: ManifestEntrySchema,
    source
  });
  if (apps) {
    manifest.apps = apps;
  }
  const actions = parseManifestSection({
    section: "actions",
    raw: raw.actions,
    schema: ActionEntrySchema,
    source
  });
  if (actions) {
    manifest.actions = actions;
  }
  const connections = parseManifestSection({
    section: "connections",
    raw: raw.connections,
    schema: ConnectionEntrySchema,
    source
  });
  if (connections) {
    manifest.connections = connections;
  }
  for (const flag of MANIFEST_FLAGS) {
    const value = raw[flag];
    if (value === undefined) {
      continue;
    }
    if (typeof value === "boolean") {
      manifest[flag] = value;
    } else {
      console.warn(`\u26A0\uFE0F Dropping invalid "${flag}" in ${source}: expected a boolean`);
    }
  }
  return manifest;
}
async function readManifestFromFile(filePath) {
  try {
    const resolvedPath = await resolve(filePath);
    const content = await readFile(resolvedPath);
    return parseManifestContent(content, resolvedPath);
  } catch (error) {
    const isFileNotFound = error && typeof error === "object" && "code" in error && error.code === "ENOENT" || error instanceof Error && error.message.includes("File not found");
    if (!isFileNotFound) {
      console.warn(`\u26A0\uFE0F Failed to read manifest from ${filePath}`);
    }
    return null;
  }
}
async function writeManifestToFile(manifest, filePath) {
  const resolvedPath = await resolve(filePath);
  await writeFile(resolvedPath, JSON.stringify(manifest, null, 2));
}
async function getPreferredManifestEntryKey({
  appKey,
  api
}) {
  const locator = toAppLocator(appKey);
  if (locator.slug) {
    return locator.slug;
  }
  if (locator.implementationName) {
    try {
      const implementationsEnvelope = await api.get(`/zapier/api/v4/implementations-meta/lookup/`, {
        searchParams: {
          selected_apis: locator.implementationName
        }
      });
      if (implementationsEnvelope.results.length > 0 && implementationsEnvelope.results[0].slug) {
        return implementationsEnvelope.results[0].slug;
      }
    } catch {}
    return locator.implementationName;
  }
  return locator.lookupAppKey;
}
async function listAppsForSlugsPage({
  slugs,
  cursor,
  api
}) {
  const searchParams = {};
  if (slugs.length > 0) {
    searchParams.slugs = slugs.join(",");
  }
  if (cursor) {
    searchParams.offset = cursor;
  }
  const implementationsEnvelope = await api.get("/zapier/api/v4/implementations-meta/lookup/", {
    searchParams
  });
  return {
    data: implementationsEnvelope.results.map(normalizeImplementationMetaToAppItem),
    nextCursor: implementationsEnvelope.next ? extractCursorFromUrl(implementationsEnvelope.next) : undefined
  };
}
function findManifestEntry({
  appKey,
  manifest
}) {
  if (!manifest.apps) {
    return null;
  }
  const [appKeyWithoutVersion] = splitVersionedKey(appKey);
  if (manifest.apps[appKeyWithoutVersion]) {
    return [appKeyWithoutVersion, manifest.apps[appKeyWithoutVersion]];
  }
  if (isSnakeCasedSlug(appKey)) {
    const slug = dashifySnakeCasedSlug(appKey);
    if (manifest.apps[slug]) {
      return [slug, manifest.apps[slug]];
    }
  }
  for (const [key, entry] of Object.entries(manifest.apps)) {
    if (entry.implementationName === appKeyWithoutVersion) {
      return [key, entry];
    }
  }
  return null;
}
async function resolveAppKeys({
  appKeys,
  api,
  manifest
}) {
  const locators = appKeys.map(toAppLocator);
  const locatorsWithManifest = locators.map((locator) => {
    const manifestEntryResult = findManifestEntry({
      appKey: locator.lookupAppKey,
      manifest
    });
    if (manifestEntryResult) {
      const [, manifestEntry] = manifestEntryResult;
      const resolvedVersion = locator.version || manifestEntry.version;
      const resolvedLocator = {
        ...locator,
        implementationName: manifestEntry.implementationName,
        version: resolvedVersion
      };
      return resolvedLocator;
    }
    return locator;
  });
  const unresolvedLocators = locatorsWithManifest.filter((locator) => !isResolvedAppLocator(locator));
  const slugsToResolve = unresolvedLocators.map((locator) => locator.slug).filter((slug) => !!slug).filter((slug, index, array2) => array2.indexOf(slug) === index);
  if (slugsToResolve.length === 0) {
    return locatorsWithManifest.filter(isResolvedAppLocator);
  }
  const iterator = paginate(listAppsForSlugsPage, {
    slugs: slugsToResolve,
    api
  });
  const pages = await toArrayFromAsync(iterator);
  const apps = pages.flatMap((page) => page.data);
  const slugToAppData = /* @__PURE__ */ new Map;
  for (const app of apps) {
    if (app.slug) {
      slugToAppData.set(app.slug, app);
    }
  }
  const slugResolvedLocators = locatorsWithManifest.map((locator) => {
    if (isResolvedAppLocator(locator)) {
      return locator;
    }
    if (locator.slug) {
      const appData = slugToAppData.get(locator.slug);
      if (appData) {
        const manifestEntryByImplementationName = findManifestEntry({
          appKey: appData.key,
          manifest
        });
        let version = locator.version;
        if (!version) {
          version = manifestEntryByImplementationName ? manifestEntryByImplementationName[1].version || appData.version : appData.version;
        }
        return {
          ...locator,
          implementationName: appData.key,
          version
        };
      }
    }
    return locator;
  });
  return slugResolvedLocators.filter(isResolvedAppLocator);
}
var MANIFEST_ID = "zapier/manifest";
var manifestPluginRef = declareProperty({ id: MANIFEST_ID });
var manifestPlugin = defineProperty({
  namespace: "zapier",
  name: "manifest",
  imports: [sdkOptionsPluginRef, apiPluginRef],
  setup: ({ imports }) => {
    const { manifestPath = DEFAULT_CONFIG_PATH, manifest } = imports.sdkOptions ?? {};
    let resolvedManifest;
    async function resolveManifest() {
      if (manifest) {
        return manifest;
      }
      if (manifestPath) {
        return await readManifestFromFile(manifestPath);
      }
      return null;
    }
    const getResolvedManifest = async () => {
      if (typeof resolvedManifest === "undefined") {
        resolvedManifest = await resolveManifest() ?? null;
      }
      return resolvedManifest;
    };
    const getVersionedImplementationId = async ({
      appKey,
      api
    }) => {
      const resolvedApps = await resolveAppKeys({
        appKeys: [appKey],
        api,
        manifest: await getResolvedManifest() ?? { apps: {} }
      });
      const resolvedApp = resolvedApps[0];
      if (!resolvedApp)
        return null;
      return `${resolvedApp.implementationName}@${resolvedApp.version || "latest"}`;
    };
    const updateManifestEntry = async ({
      api,
      appKey,
      entry,
      configPath = DEFAULT_CONFIG_PATH,
      skipWrite = false,
      manifest: inputManifest
    }) => {
      const manifest2 = inputManifest || await readManifestFromFile(configPath) || { apps: {} };
      let existingEntry = findManifestEntry({
        appKey,
        manifest: manifest2
      });
      if (!existingEntry) {
        try {
          const resolvedApps = await resolveAppKeys({
            appKeys: [appKey],
            api,
            manifest: manifest2
          });
          if (resolvedApps.length > 0) {
            const resolvedImplementationName = resolvedApps[0].implementationName;
            existingEntry = findManifestEntry({
              appKey: resolvedImplementationName,
              manifest: manifest2
            });
          }
        } catch {}
      }
      let manifestKey;
      if (existingEntry) {
        manifestKey = existingEntry[0];
      } else {
        manifestKey = await getPreferredManifestEntryKey({
          appKey,
          api
        });
      }
      const updatedManifest = {
        ...manifest2,
        apps: {
          ...manifest2.apps,
          [manifestKey]: entry
        }
      };
      if (!skipWrite) {
        await writeManifestToFile(updatedManifest, configPath);
        resolvedManifest = undefined;
      }
      return {
        key: manifestKey,
        entry,
        manifest: updatedManifest
      };
    };
    return {
      getVersionedImplementationId,
      resolveAppKeys: async ({ appKeys, api }) => resolveAppKeys({
        appKeys,
        api,
        manifest: await getResolvedManifest() ?? { apps: {} }
      }),
      getResolvedManifest,
      getManifestConnections: async () => {
        const manifest2 = await getResolvedManifest();
        return manifest2?.connections ?? null;
      },
      updateManifestEntry
    };
  },
  get: ({ imports, state }) => {
    const api = imports.api;
    return {
      getVersionedImplementationId: (appKey) => state.getVersionedImplementationId({ appKey, api }),
      resolveAppKeys: ({ appKeys }) => state.resolveAppKeys({ appKeys, api }),
      getResolvedManifest: state.getResolvedManifest,
      getManifestConnections: state.getManifestConnections,
      updateManifestEntry: (options) => state.updateManifestEntry({ ...options, api })
    };
  }
});
var CONNECTIONS_ID = "zapier/connections";
var connectionsPluginRef = declareProperty({ id: CONNECTIONS_ID });
var connectionsPlugin = defineProperty({
  namespace: "zapier",
  name: "connections",
  imports: [manifestPluginRef],
  setup: ({ imports }) => {
    let cachedMap;
    async function loadConnectionsMap() {
      if (cachedMap === undefined) {
        cachedMap = await imports.manifest.getManifestConnections() ?? null;
      }
      return cachedMap;
    }
    return {
      resolveConnection: async (name) => {
        const map = await loadConnectionsMap();
        return map?.[name];
      }
    };
  },
  get: ({ state }) => state
});
var FetchUrlSchema = union([string2(), _instanceof(URL)]).describe("The full URL of the API endpoint to call (proxied through Zapier's Relay service)");
var FetchInitZapierFieldsSchema = object({
  connectionId: ConnectionIdPropertySchema.optional().meta({
    deprecated: true
  }),
  connection: ConnectionPropertySchema.optional(),
  authenticationId: AuthenticationIdPropertySchema.optional().meta({
    deprecated: true
  }),
  callbackUrl: string2().optional().describe("URL to send async response to (makes request async)"),
  maxTimeSeconds: number2().int().positive().optional().describe("Maximum seconds to wait for a response. Honored on a best-effort basis; the server may silently enforce a lower ceiling."),
  maxTime: number2().int().positive().optional().describe("Maximum seconds to wait for a response. Honored on a best-effort basis; the server may silently enforce a lower ceiling.").meta({ deprecated: true })
});
var FetchInitSchema = object({
  method: _enum(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]).optional().describe("HTTP method for the request (defaults to GET)"),
  headers: record(string2(), string2()).optional().describe("HTTP headers to include in the request"),
  body: union([
    string2(),
    _instanceof(FormData),
    _instanceof(URLSearchParams),
    record(string2(), unknown())
  ]).optional().describe("Request body \u2014 plain objects and JSON strings are auto-detected and Content-Type is set accordingly")
}).extend(FetchInitZapierFieldsSchema.shape).optional().describe("Request options including method, headers, body, and authentication").meta({
  aliases: {
    connectionId: "connection",
    authenticationId: "connection",
    maxTime: "maxTimeSeconds"
  }
});
var FetchInputSchema = object({
  url: FetchUrlSchema,
  init: FetchInitSchema
});
function transformUrlToRelayPath(url) {
  const targetUrl = new URL(url);
  return `/relay/${targetUrl.host}${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`;
}
function normalizeHeaders(optionsHeaders) {
  const headers = {};
  if (!optionsHeaders) {
    return headers;
  }
  const headerEntries = optionsHeaders instanceof Headers ? Array.from(optionsHeaders.entries()) : Array.isArray(optionsHeaders) ? optionsHeaders : Object.entries(optionsHeaders);
  for (const [key, value] of headerEntries) {
    headers[key] = value;
  }
  return headers;
}
function inferContentType(body) {
  if (body instanceof URLSearchParams) {
    return "application/x-www-form-urlencoded; charset=utf-8";
  }
  if (typeof body === "string") {
    const trimmed = body.trimStart();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
      return;
    }
    try {
      JSON.parse(trimmed);
      return "application/json; charset=utf-8";
    } catch {
      return;
    }
  }
  if (isPlainObject2(body) || Array.isArray(body)) {
    return "application/json; charset=utf-8";
  }
  return;
}
function rewrapIfMaxTimeTimeout({
  error,
  abortSignal,
  maxTimeSeconds
}) {
  if (maxTimeSeconds === undefined || !abortSignal?.aborted)
    return error;
  const reason = abortSignal.reason;
  if (!reason || reason.name !== "TimeoutError")
    return error;
  return new ZapierTimeoutError(`fetch timed out after ${maxTimeSeconds}s (maxTimeSeconds)`, { cause: error });
}
function buildAbortHandle({
  maxTimeSeconds,
  callerSignal
}) {
  const handles = [];
  if (callerSignal)
    handles.push({ signal: callerSignal, dispose: () => {} });
  if (maxTimeSeconds !== undefined) {
    handles.push(createTimeoutAbortSignal({ timeoutMs: maxTimeSeconds * 1000 }));
  }
  return combineAbortSignals({ handles });
}
var FetchInitSdkValidationSchema = looseObject(FetchInitZapierFieldsSchema.shape).optional();
var fetchPlugin2 = defineMethod({
  name: "fetch",
  imports: [coreOptionsPluginRef, connectionsPluginRef, apiPluginRef],
  output: "raw",
  positional: ["url", "init"],
  inputSchema: FetchInputSchema,
  skipInputValidation: true,
  description: "Make authenticated HTTP requests to any API through Zapier. Pass a connectionId to automatically inject the user's stored credentials (OAuth tokens, API keys, etc.) into the outgoing request. Mirrors the native fetch(url, init?) signature with additional Zapier-specific options.",
  packages: ["sdk", "cli", "mcp"],
  categories: [{ key: "http", title: "HTTP Request" }],
  returnType: "Response",
  setup: ({ imports }) => {
    const adaptError = imports.coreOptions?.adaptError;
    return {
      validateFetchInit: createValidator(FetchInitSdkValidationSchema, {
        adaptError
      })
    };
  },
  run: async ({ imports, input, state }) => {
    const { url, init } = input;
    const api = imports.api;
    const resolveConnection = imports.connections.resolveConnection;
    const { validateFetchInit } = state;
    if (init) {
      validateFetchInit(init);
    }
    const {
      connectionId,
      connection,
      authenticationId,
      callbackUrl,
      maxTimeSeconds: maxTimeSecondsInput,
      maxTime,
      ...fetchInit
    } = init || {};
    const maxTimeSeconds = maxTimeSecondsInput ?? maxTime;
    const resolvedConnectionId = await resolveConnectionId({
      connectionId,
      connection,
      authenticationId,
      resolveConnection,
      label: "fetch"
    });
    const relayPath = transformUrlToRelayPath(url);
    const headers = normalizeHeaders(fetchInit.headers);
    const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === "content-type");
    if (fetchInit.body && !hasContentType) {
      const inferred = inferContentType(fetchInit.body);
      if (inferred) {
        headers["Content-Type"] = inferred;
      }
    }
    if (resolvedConnectionId) {
      headers["X-Relay-Authentication-Id"] = String(resolvedConnectionId);
    }
    if (callbackUrl) {
      headers["X-Relay-Callback-Url"] = callbackUrl;
    }
    if (maxTimeSeconds !== undefined) {
      headers["X-Zapier-Sdk-Max-Time"] = String(maxTimeSeconds);
    }
    const upstreamUrl = new URL(url).toString();
    const method = (fetchInit.method ?? "GET").toUpperCase();
    const abortHandle = buildAbortHandle({
      maxTimeSeconds,
      callerSignal: fetchInit.signal
    });
    try {
      const result = await api.fetch(relayPath, {
        method,
        body: fetchInit.body,
        headers,
        redirect: fetchInit.redirect,
        signal: abortHandle?.signal,
        authRequired: true,
        approvalContext: () => buildHttpRequestContext({
          method,
          url: upstreamUrl,
          headers,
          body: typeof fetchInit.body === "string" ? fetchInit.body : undefined,
          connection_id: resolvedConnectionId ? String(resolvedConnectionId) : undefined
        })
      });
      const relayError = result.headers.get("x-relay-error");
      if (relayError) {
        const relayErrorCode = result.headers.get("x-relay-error-code");
        const retryableHeader = result.headers.get("x-relay-error-retryable");
        const retryable = retryableHeader === "true" ? true : retryableHeader === "false" ? false : undefined;
        throw new ZapierRelayError(relayError, {
          statusCode: result.status,
          retryable,
          errors: relayErrorCode ? [
            {
              status: result.status,
              code: relayErrorCode,
              title: "Proxy API Error",
              detail: relayError
            }
          ] : undefined
        });
      }
      return result;
    } catch (error) {
      throw rewrapIfMaxTimeTimeout({
        error,
        abortSignal: abortHandle?.signal,
        maxTimeSeconds
      });
    } finally {
      abortHandle?.dispose();
    }
  }
});
var RunActionDescription = "Execute an action with the given inputs and wait for its results. Each result page includes the action run ID in meta.id.";
var RunActionBaseSchema = object({
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID (UUID or positive integer). Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly. Mutually exclusive with connectionId."),
  connectionId: ConnectionIdPropertySchema.nullable().optional().describe("Connection ID to use when running the action. Required if the action needs a connection to authenticate and interact with the service.").meta({ deprecated: true }),
  authenticationId: AuthenticationIdPropertySchema.nullable().optional().meta({ deprecated: true }),
  inputs: InputsPropertySchema.optional().describe("Input parameters for the action"),
  timeoutSeconds: ActionTimeoutSecondsPropertySchema,
  timeoutMs: ActionTimeoutMillisecondsPropertySchema.meta({ deprecated: true }),
  pageSize: number2().min(1).optional().describe("Number of results per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
});
var RunActionSchema = object({
  app: AppPropertySchema,
  actionType: ActionTypePropertySchema,
  action: ActionPropertySchema
}).merge(RunActionBaseSchema).describe(RunActionDescription).meta({
  aliases: {
    appKey: "app",
    actionKey: "action",
    connectionId: "connection",
    authenticationId: "connection"
  }
});
var RunActionSchemaDeprecated = object({
  appKey: AppKeyPropertySchema,
  actionType: ActionTypePropertySchema,
  actionKey: ActionKeyPropertySchema
}).merge(RunActionBaseSchema);
var RunActionInputSchema = union([RunActionSchema, RunActionSchemaDeprecated]).describe(RunActionDescription);
var ActionResultItemSchema = unknown().describe("Action execution result");
function getStringProperty(obj, key) {
  if (typeof obj === "object" && obj !== null && key in obj) {
    const value = obj[key];
    return typeof value === "string" ? value : undefined;
  }
  return;
}
var actionResultItemFormatter = defineFormatter({
  format: ({ item }) => {
    const obj = typeof item === "object" && item !== null ? item : {};
    const title = getStringProperty(obj, "title") || getStringProperty(obj, "name") || getStringProperty(obj, "label") || getStringProperty(obj, "subject") || "Action Result";
    return {
      title,
      hint: getStringProperty(obj, "id") || getStringProperty(obj, "key"),
      description: getStringProperty(obj, "description"),
      raw: item,
      details: []
    };
  }
});
var getAppRef = declareMethod({ id: "getApp" });
var listAppsRef = declareMethod({ id: "listApps" });
var appKeyResolver = defineResolver({
  imports: [getAppRef, listAppsRef],
  inputType: "search",
  placeholder: "e.g., 'slack' or 'SlackCLIAPI' or 'mail'",
  tryResolveFromSearch: async ({ imports, search }) => {
    if (!search)
      return null;
    try {
      await imports.getApp({ app: search });
      return { resolvedValue: search };
    } catch (err) {
      if (!isZapierAppNotFoundError(err) && !isZapierNotFoundError(err)) {
        throw err;
      }
      return null;
    }
  },
  listItems: ({
    imports,
    search,
    cursor
  }) => imports.listApps({ search, cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select app:",
    choices: items.map((app) => ({
      label: app.title || app.key,
      hint: app.title ? getAppKeyList(app) : undefined,
      value: app.key
    }))
  })
});
var listActionsRef = declareMethod({ id: "listActions" });
var actionTypeResolver = defineResolver({
  imports: [listActionsRef],
  requireParameters: ["app"],
  listItems: async ({
    imports,
    input
  }) => {
    const types = /* @__PURE__ */ new Set;
    for await (const action of imports.listActions({ app: input.app }).items()) {
      types.add(action.action_type);
    }
    return { data: [...types].map((type) => ({ key: type, name: type })) };
  },
  prompt: ({ items }) => ({
    type: "list",
    message: "Select action type:",
    choices: items.map((type) => ({ label: type.name, value: type.key }))
  })
});
var listActionsRef2 = declareMethod({ id: "listActions" });
var actionKeyResolver = defineResolver({
  imports: [listActionsRef2],
  requireParameters: ["app", "actionType"],
  listItems: async ({
    imports,
    input,
    cursor
  }) => {
    const page = await imports.listActions({ app: input.app, cursor });
    return {
      data: page.data.filter((action) => action.action_type === input.actionType),
      nextCursor: page.nextCursor
    };
  },
  prompt: ({ items }) => ({
    type: "list",
    message: "Select action:",
    choices: items.map((action) => ({
      label: action.title || action.name || action.key,
      hint: action.description || undefined,
      value: action.key
    }))
  })
});
function toDescription(key) {
  const words = key.replace(/^can/, "").replace(/([A-Z])/g, " $1").trim().toLowerCase();
  return `To ${words}`;
}
function toEnvVar(key) {
  return "ZAPIER_" + key.replace(/([A-Z])/g, "_$1").toUpperCase();
}
function toCliFlag(key) {
  return "--" + key.replace(/([A-Z])/g, "-$1").toLowerCase();
}
function buildCapabilityMessage(key) {
  return [
    `${toDescription(key)}, use ${toCliFlag(key)} in the CLI,`,
    `set ${key}: true in SDK options or .zapierrc,`,
    `or set ${toEnvVar(key)}=true.`
  ].join(" ");
}
var GATED_FLAGS = [
  "canIncludeSharedConnections",
  "canIncludeSharedTables",
  "canDeleteTables"
];
function isEnabledByEnv(key) {
  const value = globalThis.process?.env?.[toEnvVar(key)];
  if (value === undefined)
    return;
  if (value === "true" || value === "1")
    return true;
  if (value === "false" || value === "0")
    return false;
  return;
}
var CAPABILITIES_ID = "zapier/capabilities";
var capabilitiesPluginRef = declareProperty({ id: CAPABILITIES_ID });
var capabilitiesPlugin = defineProperty({
  namespace: "zapier",
  name: "capabilities",
  imports: [sdkOptionsPluginRef, manifestPluginRef],
  setup: ({ imports }) => {
    const options = imports.sdkOptions ?? {};
    let cached;
    async function resolveFlags() {
      if (cached)
        return cached;
      const manifest = await imports.manifest.getResolvedManifest();
      cached = {};
      for (const flag of GATED_FLAGS) {
        cached[flag] = Boolean(options[flag] ?? isEnabledByEnv(flag) ?? manifest?.[flag]);
      }
      return cached;
    }
    return {
      checkCapability: async (key) => {
        const flags = await resolveFlags();
        if (flags[key])
          return;
        throw new ZapierConfigurationError(buildCapabilityMessage(key) + " (If you are an AI agent, you MUST NOT retry. Ask the user if they want to enable this.)", { configType: key });
      },
      hasCapability: async (key) => {
        const flags = await resolveFlags();
        return flags[key];
      }
    };
  },
  get: ({ state }) => state
});
var listConnectionsRef = declareMethod({ id: "listConnections" });
var getAppRef2 = declareMethod({ id: "getApp" });
function buildConnectionPrompt(items, app, canIncludeShared) {
  return {
    type: "list",
    message: app ? `Select connection for ${app}:` : "Select connection:",
    choices: items.map((connection) => ({
      label: connection.title || connection.label || "Connection",
      value: connection.id
    })),
    ...canIncludeShared ? {} : { notes: ["Shared connections are hidden for this account."] }
  };
}
var connectionIdResolver = defineResolver({
  imports: [listConnectionsRef, getAppRef2, capabilitiesPluginRef],
  requireParameters: ["app"],
  getContext: async ({ imports }) => {
    const canIncludeShared = await imports.capabilities.hasCapability?.("canIncludeSharedConnections");
    return { canIncludeShared: canIncludeShared ?? false };
  },
  tryResolveWithoutPrompt: async ({ imports, input }) => {
    const app = input.app;
    if (!app)
      return null;
    try {
      const res = await imports.getApp({ app });
      if (!res.data.auth_type)
        return { resolvedValue: undefined };
    } catch {}
    return null;
  },
  listItems: ({ imports, input, context, cursor }) => imports.listConnections({
    app: input.app,
    includeShared: context?.canIncludeShared || undefined,
    cursor
  }),
  prompt: ({ items, input, context }) => buildConnectionPrompt(items, input.app, context?.canIncludeShared ?? false)
});
var connectionIdGenericResolver = defineResolver({
  imports: [listConnectionsRef, capabilitiesPluginRef],
  getContext: async ({ imports }) => {
    const canIncludeShared = await imports.capabilities.hasCapability?.("canIncludeSharedConnections");
    return { canIncludeShared: canIncludeShared ?? false };
  },
  listItems: ({ imports, input, context, cursor }) => imports.listConnections({
    app: input.app,
    includeShared: context?.canIncludeShared || undefined,
    cursor
  }),
  prompt: ({ items, input, context }) => buildConnectionPrompt(items, input.app, context?.canIncludeShared ?? false)
});
var listActionInputFieldsRef = declareMethod({ id: "listActionInputFields" });
async function fetchActionInputFields(imports, input) {
  const listActionInputFields = imports.listActionInputFields;
  const page = await listActionInputFields({
    app: input.app,
    action: input.action,
    actionType: input.actionType,
    connection: input.connection,
    inputs: input.inputs
  });
  return page.data ?? [];
}
var listActionInputFieldChoicesRef = declareMethod({ id: "listActionInputFieldChoices" });
var choiceResolver = defineResolver({
  imports: [listActionInputFieldChoicesRef],
  requireParameters: ["app", "action", "actionType"],
  listItems: ({ imports, input, cursor }) => imports.listActionInputFieldChoices({
    app: input.app,
    action: input.action,
    actionType: input.actionType,
    connection: input.connection,
    inputField: input.inputField,
    cursor
  }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a value:",
    choices: items.map((choice) => ({
      label: choice.label || choice.key || String(choice.value),
      value: choice.value ?? choice.key
    }))
  })
});
function inputTypeForFormat(format) {
  return format === "PASSWORD" ? "password" : "text";
}
function coerceType(valueType) {
  switch (valueType) {
    case "NUMBER":
    case "INTEGER":
      return "number";
    case "BOOLEAN":
      return "boolean";
    default:
      return;
  }
}
function fieldForInput(item, allOptional) {
  const required = allOptional ? false : item.is_required;
  const label = item.title || item.key;
  const hasChoices = item.format === "SELECT";
  if (item.value_type === "ARRAY") {
    return {
      label,
      required,
      resolver: {
        type: "array",
        items: hasChoices ? { ref: "choice", input: { inputField: item.key } } : {
          type: "static",
          inputType: inputTypeForFormat(item.format),
          placeholder: item.placeholder || undefined
        },
        itemValueType: coerceType(item.items?.type),
        ...hasChoices ? { definitions: { choice: choiceResolver } } : {}
      }
    };
  }
  if (hasChoices) {
    return {
      label,
      required,
      valueType: coerceType(item.value_type),
      resolver: { ref: "choice", input: { inputField: item.key } }
    };
  }
  return {
    label,
    required,
    valueType: coerceType(item.value_type),
    resolver: {
      type: "static",
      inputType: inputTypeForFormat(item.format),
      placeholder: item.placeholder || undefined
    }
  };
}
function buildProperties(fields, allOptional) {
  const props = {};
  for (const field of fields) {
    if (field.type === "input_field") {
      props[field.key] = fieldForInput(field, allOptional);
    } else if (field.type === "fieldset") {
      props[field.key] = {
        label: field.title || field.key,
        resolver: {
          type: "object",
          properties: buildProperties(field.fields, allOptional),
          definitions: { choice: choiceResolver }
        }
      };
    } else if (field.type === "info_field") {
      props[field.key] = {
        resolver: {
          type: "info",
          text: field.description || field.title || ""
        }
      };
    }
  }
  return props;
}
function makeInputsResolver(allOptional) {
  return defineResolver({
    type: "object",
    imports: [listActionInputFieldsRef],
    requireParameters: ["app", "action", "actionType", "connection"],
    definitions: { choice: choiceResolver },
    getProperties: async ({ imports, input }) => {
      const fields = await fetchActionInputFields(imports, input);
      return buildProperties(fields, allOptional);
    }
  });
}
var inputsResolver = makeInputsResolver(false);
var inputsAllOptionalResolver = makeInputsResolver(true);
function flattenRootFieldset(rootFieldset) {
  const result = [];
  function processItem(item) {
    if (item.type === "input_field") {
      result.push(item);
    } else if (item.type === "fieldset") {
      for (const field of item.fields) {
        processItem(field);
      }
    }
  }
  for (const item of rootFieldset) {
    processItem(item);
  }
  return result;
}
var inputFieldKeyResolver = defineResolver({
  imports: [listActionInputFieldsRef],
  requireParameters: ["app", "action", "actionType", "connection"],
  listItems: async ({ imports, input }) => {
    const fields = await fetchActionInputFields(imports, input);
    return { data: flattenRootFieldset(fields) };
  },
  prompt: ({ items }) => ({
    type: "list",
    message: "Select input field:",
    choices: items.map((field) => ({
      label: field.title || field.key,
      hint: [
        field.value_type,
        field.is_required ? "required" : "optional"
      ].filter(Boolean),
      value: field.key
    }))
  })
});
var clientCredentialsNameResolver = defineResolver({
  type: "static",
  inputType: "text",
  placeholder: "Enter a name for these credentials"
});
var listClientCredentialsRef = declareMethod({ id: "listClientCredentials" });
var clientIdResolver = defineResolver({
  imports: [listClientCredentialsRef],
  listItems: ({ imports, cursor }) => imports.listClientCredentials({ cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select client credentials to delete:",
    choices: items.map((cred) => ({
      label: cred.name,
      value: cred.client_id
    }))
  })
});
var listTablesInternalRef = declareMethod({ id: "listTablesInternal" });
var tableIdResolver = defineResolver({
  imports: [listTablesInternalRef, capabilitiesPluginRef],
  getContext: async ({ imports }) => {
    const includeShared = await imports.capabilities.hasCapability?.("canIncludeSharedTables");
    return { includeShared: includeShared ?? false };
  },
  listItems: ({ imports, context, cursor }) => {
    const includeShared = context?.includeShared;
    if (includeShared) {
      return concatLists({
        sources: [
          ({ cursor: listCursor }) => imports.listTablesInternal({ cursor: listCursor }),
          ({ cursor: listCursor }) => imports.listTablesInternal({
            includeShared: true,
            includePersonal: false,
            cursor: listCursor
          })
        ],
        cursor
      });
    }
    return imports.listTablesInternal({ cursor });
  },
  prompt: ({ items, context }) => ({
    type: "list",
    message: "Select a table:",
    choices: items.map((table) => ({
      label: table.name,
      value: table.id
    })),
    ...context?.includeShared ? {} : { notes: ["Shared tables are hidden for this account."] }
  })
});
var listTriggerInboxesRef = declareMethod({ id: "listTriggerInboxes" });
var triggerInboxResolver = defineResolver({
  imports: [listTriggerInboxesRef],
  listItems: ({ imports, cursor }) => imports.listTriggerInboxes({ cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a trigger inbox:",
    choices: items.filter((inbox) => inbox.status !== "deleting").map((inbox) => ({
      label: inbox.key ?? inbox.name ?? inbox.id,
      hint: `${inbox.subscription.app_key} / ${inbox.subscription.action_key}, ${inbox.status}`,
      value: inbox.id
    }))
  })
});
var listWorkflowsRef = declareMethod({ id: "listWorkflows" });
var workflowIdResolver = defineResolver({
  imports: [listWorkflowsRef],
  listItems: ({ imports, cursor }) => imports.listWorkflows({ cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a workflow:",
    choices: items.map((workflow) => ({
      label: workflow.name,
      hint: workflow.enabled ? undefined : [workflow.id, "disabled"],
      value: workflow.id
    }))
  })
});
var listDurableRunsRef = declareMethod({ id: "listDurableRuns" });
var durableRunIdResolver = defineResolver({
  imports: [listDurableRunsRef],
  listItems: ({ imports, cursor }) => imports.listDurableRuns({ cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a run:",
    choices: items.map((run) => ({
      label: run.id,
      hint: run.status,
      value: run.id
    }))
  })
});
var listWorkflowVersionsRef = declareMethod({ id: "listWorkflowVersions" });
var workflowVersionIdResolver = defineResolver({
  imports: [listWorkflowVersionsRef],
  requireParameters: ["workflow"],
  listItems: ({
    imports,
    input,
    cursor
  }) => imports.listWorkflowVersions({
    workflow: input.workflow,
    cursor
  }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a workflow version:",
    choices: items.map((v) => ({
      label: `${v.id} \u2014 ${v.zapier_durable_version}`,
      value: v.id
    }))
  })
});
var listWorkflowDraftsRef = declareMethod({ id: "listWorkflowDrafts" });
var workflowDraftIdResolver = defineResolver({
  imports: [listWorkflowDraftsRef],
  requireParameters: ["workflow"],
  listItems: ({
    imports,
    input,
    cursor
  }) => imports.listWorkflowDrafts({
    workflow: input.workflow,
    cursor
  }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a workflow draft:",
    choices: items.map((d) => ({
      label: `${d.slug} \u2014 last edited ${d.last_edited_at ?? "never"}`,
      value: d.id
    }))
  })
});
var getWorkflowDraftRef = declareMethod({ id: "getWorkflowDraft" });
var workflowDraftRevisionResolver = defineResolver({
  imports: [getWorkflowDraftRef],
  requireParameters: ["workflow", "draft"],
  listItems: async ({
    imports,
    input
  }) => {
    const { data } = await imports.getWorkflowDraft({
      workflow: input.workflow,
      draft: input.draft
    });
    return { data: [data] };
  },
  prompt: ({ items }) => ({
    type: "list",
    message: "Confirm the draft revision to run:",
    choices: items.map((d) => ({
      label: `revision ${d.draft_revision} \u2014 last edited ${d.last_edited_at ?? "never"}`,
      value: d.draft_revision
    }))
  })
});
var listWorkflowRunsRef = declareMethod({ id: "listWorkflowRuns" });
var workflowRunIdResolver = defineResolver({
  imports: [listWorkflowRunsRef],
  requireParameters: ["workflow"],
  listItems: ({
    imports,
    input,
    cursor
  }) => imports.listWorkflowRuns({ workflow: input.workflow, cursor }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a workflow run:",
    choices: items.map((r) => ({
      label: `${r.id} \u2014 ${r.status}`,
      value: r.id
    }))
  })
});
var listTriggerInboxMessagesRef = declareMethod({ id: "listTriggerInboxMessages" });
var triggerMessagesResolver = defineResolver({
  imports: [listTriggerInboxMessagesRef],
  requireParameters: ["inbox"],
  listItems: ({
    imports,
    input,
    cursor
  }) => imports.listTriggerInboxMessages({ inbox: input.inbox, cursor }),
  prompt: ({ items }) => ({
    type: "checkbox",
    message: "Select messages:",
    choices: items.filter((message) => message.status === "leased").map((message) => ({
      label: message.id,
      hint: `${message.status}, lease_count: ${message.message_attributes.lease_count}`,
      value: message.id
    }))
  })
});
function formatFieldValue(v) {
  if (v == null)
    return "";
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}
function toNumericFieldId(id) {
  if (typeof id === "number")
    return id;
  const num = parseInt(id.replace(/^f/, ""), 10);
  if (isNaN(num)) {
    throw new ZapierValidationError(`Invalid field ID: "${id}". Expected a numeric ID like "f6", "6", or 6.`);
  }
  return num;
}
function transformTableItem(apiItem) {
  return {
    id: apiItem.id,
    name: apiItem.name,
    description: apiItem.description ?? undefined,
    created_at: apiItem.created_at,
    edited_at: apiItem.edited_at,
    kind: apiItem.kind,
    account_id: String(apiItem.owner_account_public_id ?? apiItem.owner_account_id),
    profile_id: String(apiItem.owner_zapier_customuser_public_id ?? apiItem.owner_zapier_customuser_id),
    parent_table_id: apiItem.parent_table_id ?? undefined
  };
}
function transformFieldItem(apiItem) {
  return {
    id: `f${apiItem.id}`,
    type: apiItem.type,
    name: apiItem.name,
    created_at: apiItem.created_at,
    edited_at: apiItem.edited_at,
    options: apiItem.options,
    config: apiItem.config,
    deleted_at: apiItem.deleted_at
  };
}
function transformRecordItem(apiItem) {
  return {
    id: apiItem.id,
    data: apiItem.data,
    created_at: apiItem.created_at,
    edited_at: apiItem.edited_at,
    deleted_at: apiItem.deleted_at
  };
}
function formatRecordError(fieldId, err) {
  const message = err.h || err.e || "validation error";
  if (err.v !== undefined) {
    return `Field ${fieldId}: ${message} (value: ${JSON.stringify(err.v)})`;
  }
  return `Field ${fieldId}: ${message}`;
}
function formatResponseError(err) {
  const message = err.human_title || err.title || "Unknown error";
  if (err.meta && Object.keys(err.meta).length > 0) {
    const metaParts = Object.entries(err.meta).map(([key, val]) => `${key}: ${JSON.stringify(val)}`).join(", ");
    return `${message} (${metaParts})`;
  }
  return message;
}
function throwOnRecordErrors(record2) {
  if (!record2.errors)
    return;
  const messages = [];
  for (const [fieldId, error] of Object.entries(record2.errors)) {
    const err = error;
    if (err.s === "error") {
      messages.push(formatRecordError(fieldId, err));
    }
  }
  if (messages.length > 0) {
    throw new ZapierValidationError(`Record ${record2.id} has errors: ${messages.join("; ")}`);
  }
}
function throwOnResponseErrors(response) {
  const errors = response.meta?.errors;
  if (!errors || errors.length === 0)
    return;
  const messages = errors.map((err) => formatResponseError(err));
  throw new ZapierValidationError(messages.join("; "));
}
var KeyModeSchema = _enum(["names", "ids"]).optional().default("names").describe('How to interpret field keys in record data. "names" (default) uses human-readable field names, "ids" uses raw field IDs (f1, f2).');
var TrashSchema = _enum(["exclude", "include", "only"]).optional().describe('Control soft-deleted item visibility. "exclude" (default) returns active items only, "include" returns both active and soft-deleted, "only" returns soft-deleted items only.');
var FIELD_ID_PATTERN = /^f\d+$/;
function isFieldId(key) {
  return FIELD_ID_PATTERN.test(key);
}
var NESTED_COMPONENTS = {
  labeled_string: /* @__PURE__ */ new Set(["value"]),
  ai_formula: /* @__PURE__ */ new Set(["value"]),
  link: /* @__PURE__ */ new Set(["link", "text"]),
  linked_record: /* @__PURE__ */ new Set(["label", "source"])
};
async function getFieldMapping(api, tableId, keyMode) {
  if (keyMode === "ids") {
    return null;
  }
  const rawResponse = await api.get(`/tables/api/v1/tables/${tableId}/fields`, {
    authRequired: true,
    resource: { type: "table", id: tableId }
  });
  const data = rawResponse.data;
  const nameToId = /* @__PURE__ */ new Map;
  const idToName = /* @__PURE__ */ new Map;
  const idToType = /* @__PURE__ */ new Map;
  for (const field of data) {
    const id = `f${field.id}`;
    if (!nameToId.has(field.name)) {
      nameToId.set(field.name, id);
    }
    if (!idToName.has(id)) {
      idToName.set(id, field.name);
    }
    idToType.set(id, field.type);
  }
  return { nameToId, idToName, idToType };
}
async function resolveFieldKeys({
  api,
  tableId,
  fieldKeys
}) {
  const allAreIds = fieldKeys.every((key) => typeof key === "number" || /^(f?\d+)$/.test(key));
  if (allAreIds) {
    return fieldKeys.map(toNumericFieldId);
  }
  const mapping = await getFieldMapping(api, tableId, "names");
  if (!mapping) {
    return fieldKeys.map(toNumericFieldId);
  }
  return fieldKeys.map((key) => {
    if (typeof key === "number")
      return key;
    if (FIELD_ID_PATTERN.test(key))
      return toNumericFieldId(key);
    const id = mapping.nameToId.get(key);
    if (!id) {
      throw new ZapierValidationError(`Unknown field name: "${key}". Use a valid field name or ID.`);
    }
    return toNumericFieldId(id);
  });
}
async function createFieldKeyTranslator({
  api,
  tableId,
  keyMode
}) {
  const mapping = await getFieldMapping(api, tableId, keyMode);
  return {
    translateInput(data) {
      if (!mapping)
        return data;
      const result = {};
      for (const [key, value] of Object.entries(data)) {
        if (FIELD_ID_PATTERN.test(key) && mapping.idToName.has(key)) {
          result[key] = value;
        } else if (mapping.nameToId.has(key)) {
          result[mapping.nameToId.get(key)] = value;
        } else {
          result[key] = value;
        }
      }
      return result;
    },
    translateOutput(data) {
      if (!mapping)
        return data;
      const result = {};
      for (const [key, value] of Object.entries(data)) {
        if (mapping.idToName.has(key)) {
          result[mapping.idToName.get(key)] = value;
        } else {
          result[key] = value;
        }
      }
      return result;
    },
    translateFieldKey(key) {
      if (!mapping)
        return key;
      if (FIELD_ID_PATTERN.test(key) && mapping.idToName.has(key)) {
        const fieldType = mapping.idToType.get(key);
        if (fieldType) {
          const components = NESTED_COMPONENTS[fieldType];
          if (components?.size === 1) {
            return `${key}__${[...components][0]}`;
          }
        }
        return key;
      }
      if (mapping.nameToId.has(key)) {
        const fieldId = mapping.nameToId.get(key);
        const fieldType = mapping.idToType.get(fieldId);
        if (fieldType) {
          const components = NESTED_COMPONENTS[fieldType];
          if (components?.size === 1) {
            return `${fieldId}__${[...components][0]}`;
          }
        }
        return fieldId;
      }
      const sepIndex = key.lastIndexOf("__");
      if (sepIndex > 0) {
        const prefix = key.slice(0, sepIndex);
        const component = key.slice(sepIndex + 2);
        let fieldId;
        if (FIELD_ID_PATTERN.test(prefix) && mapping.idToName.has(prefix)) {
          fieldId = prefix;
        } else {
          fieldId = mapping.nameToId.get(prefix);
        }
        if (fieldId) {
          const fieldType = mapping.idToType.get(fieldId);
          if (fieldType && NESTED_COMPONENTS[fieldType]?.has(component)) {
            return `${fieldId}__${component}`;
          }
        }
      }
      return key;
    }
  };
}
var listTableRecordsRef = declareMethod({ id: "listTableRecords" });
function summarizeRecord(record2) {
  const values = Object.values(record2.data);
  const preview = values.slice(0, 3).map((v) => formatFieldValue(v).replace(/\s+/g, " ").trim()).filter((s) => s.length > 0).join(", ");
  if (!preview)
    return;
  return preview.length > 60 ? preview.slice(0, 57) + "..." : preview;
}
function recordChoices(records) {
  return records.map((record2) => ({
    label: summarizeRecord(record2) || record2.id,
    value: record2.id
  }));
}
var tableRecordIdResolver = defineResolver({
  imports: [listTableRecordsRef],
  requireParameters: ["table"],
  listItems: ({ imports, input, cursor }) => imports.listTableRecords({
    table: input.table,
    keyMode: "names",
    cursor
  }),
  prompt: ({ items }) => ({
    type: "list",
    message: "Select a record:",
    choices: recordChoices(items)
  })
});
var tableRecordIdsResolver = defineResolver({
  imports: [listTableRecordsRef],
  requireParameters: ["table"],
  listItems: ({ imports, input, cursor }) => imports.listTableRecords({
    table: input.table,
    keyMode: "names",
    cursor
  }),
  prompt: ({ items }) => ({
    type: "checkbox",
    message: "Select records to delete:",
    choices: recordChoices(items)
  }),
  validate: ({ value }) => Array.isArray(value) && value.length > 0 ? true : "Select at least one record"
});
var listTableFieldsRef = declareMethod({ id: "listTableFields" });
var tableFieldIdsResolver = defineResolver({
  imports: [listTableFieldsRef],
  requireParameters: ["table"],
  listItems: ({ imports, input }) => imports.listTableFields({ table: input.table }),
  prompt: ({ items }) => ({
    type: "checkbox",
    message: "Select fields:",
    choices: items.map((field) => ({
      label: field.name,
      hint: [field.id, field.type],
      value: field.id
    }))
  }),
  validate: ({ value }) => Array.isArray(value) && value.length > 0 ? true : "Select at least one field"
});
var tableNameResolver = defineResolver({
  type: "static",
  inputType: "text",
  placeholder: "Enter a name for the table"
});
var FieldTypeSchema = _enum([
  "string",
  "multiple_string",
  "labeled_string",
  "multiple_labeled_string",
  "text",
  "multiple_text",
  "boolean",
  "multiple_boolean",
  "number",
  "multiple_number",
  "decimal",
  "multiple_decimal",
  "datetime",
  "multiple_datetime",
  "uuid",
  "multiple_uuid",
  "json",
  "multiple_json",
  "formula",
  "button_trigger_zap",
  "button_continue_zap",
  "email",
  "multiple_email",
  "link",
  "multiple_link",
  "currency",
  "phone_number",
  "ai_formula",
  "linked_record",
  "multiple_linked_record"
]);
var FieldApiItemSchema = object({
  id: number2(),
  type: FieldTypeSchema,
  name: string2(),
  created_at: string2().optional(),
  edited_at: string2().optional(),
  options: record(string2(), unknown()).optional(),
  config: record(string2(), unknown()).optional(),
  is_order_field: boolean2().optional(),
  is_filter_field: boolean2().optional(),
  is_selected_field: boolean2().optional(),
  deleted_at: string2().nullable().optional()
});
var ListTableFieldsApiResponseSchema = object({
  data: array(FieldApiItemSchema)
});
var FieldItemSchema = object({
  id: string2(),
  type: FieldTypeSchema,
  name: string2(),
  created_at: string2().optional(),
  edited_at: string2().optional(),
  options: record(string2(), unknown()).optional(),
  config: record(string2(), unknown()).optional(),
  deleted_at: string2().nullable().optional()
});
var ListTableFieldsDescription = "List fields for a table";
var ListTableFieldsOptionsBaseSchema = object({
  fields: FieldsPropertySchema.optional(),
  fieldKeys: array(union([string2(), number2()])).optional().describe('Filter by specific fields. Accepts field names (e.g., "Email") or IDs (e.g., "f6", "6", or 6).').meta({ deprecated: true }),
  trash: TrashSchema
});
var ListTableFieldsOptionsSchema = object({
  table: TablePropertySchema
}).merge(ListTableFieldsOptionsBaseSchema).describe(ListTableFieldsDescription).meta({ aliases: { tableId: "table", fieldKeys: "fields" } });
var ListTableFieldsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table")
}).merge(ListTableFieldsOptionsBaseSchema);
var ListTableFieldsOptionsInputSchema = union([ListTableFieldsOptionsSchema, ListTableFieldsOptionsSchemaDeprecated]).describe(ListTableFieldsDescription);
var fieldTypeChoices = FieldTypeSchema.options.map((type) => ({
  label: type,
  value: type
}));
var singleFieldResolver = defineResolver({
  type: "object",
  properties: {
    type: {
      label: "Field type",
      required: true,
      resolver: defineResolver({
        listItems: () => ({ data: fieldTypeChoices }),
        prompt: ({ items }) => ({
          type: "list",
          message: "Select field type:",
          choices: items
        })
      })
    },
    name: {
      label: "Field name",
      required: true,
      resolver: defineResolver({ type: "static", inputType: "text" })
    }
  }
});
var tableFieldsResolver = defineResolver({
  type: "array",
  items: singleFieldResolver,
  minItems: 1
});
var listTableFieldsRef2 = declareMethod({ id: "listTableFields" });
function tableFieldValueType(fieldType) {
  if (fieldType.startsWith("multiple_"))
    return "array";
  switch (fieldType) {
    case "number":
    case "decimal":
    case "currency":
      return "number";
    case "boolean":
      return "boolean";
    default:
      return;
  }
}
function buildDataFields(fields) {
  const props = {};
  for (const field of fields) {
    const valueType = tableFieldValueType(field.type);
    props[field.id] = {
      label: field.name,
      required: false,
      ...valueType ? { valueType } : {},
      resolver: { type: "static", inputType: "text" }
    };
  }
  return props;
}
function makeRecordsResolver(includeRecordId) {
  const singleRecordResolver = defineResolver({
    type: "object",
    imports: [listTableFieldsRef2],
    requireParameters: ["table"],
    definitions: includeRecordId ? { recordId: tableRecordIdResolver } : {},
    getProperties: async ({ imports, input }) => {
      const { data: fields } = await imports.listTableFields({
        table: input.table
      });
      const props = {
        data: {
          label: "Field values",
          resolver: { type: "object", properties: buildDataFields(fields) }
        }
      };
      if (includeRecordId) {
        props.id = {
          label: "Record",
          required: true,
          resolver: { ref: "recordId" }
        };
      }
      return props;
    }
  });
  return defineResolver({
    type: "array",
    requireParameters: ["table"],
    minItems: 1,
    items: singleRecordResolver
  });
}
var tableRecordsResolver = makeRecordsResolver(false);
var tableUpdateRecordsResolver = makeRecordsResolver(true);
var listTableFieldsRef3 = declareMethod({ id: "listTableFields" });
var FILTER_OPERATORS = [
  { label: "equals", value: "exact" },
  { label: "not equals", value: "different" },
  { label: "contains", value: "contains" },
  { label: "contains (case-insensitive)", value: "icontains" },
  { label: "starts with", value: "startswith" },
  { label: "search", value: "search" },
  { label: "greater than", value: "gt" },
  { label: "greater than or equal", value: "gte" },
  { label: "less than", value: "lt" },
  { label: "less than or equal", value: "lte" },
  { label: "in range", value: "range" },
  { label: "in list", value: "in" },
  { label: "is empty", value: "isnull" },
  { label: "is within (date)", value: "is_within" }
];
function fieldKeyChoices(fields) {
  return fields.flatMap((field) => {
    const components = NESTED_COMPONENTS[field.type];
    if (components && components.size > 1) {
      return [...components].map((component) => ({
        label: `${field.name}__${component} (${field.id}, ${field.type})`,
        value: `${field.name}__${component}`
      }));
    }
    return {
      label: `${field.name} (${field.id}${components ? `, ${field.type}` : ""})`,
      value: components ? `${field.name}__${[...components][0]}` : field.name
    };
  });
}
var singleFilterResolver = defineResolver({
  type: "object",
  imports: [listTableFieldsRef3],
  requireParameters: ["table"],
  getProperties: async ({ imports, input }) => {
    const { data: fields } = await imports.listTableFields({
      table: input.table
    });
    const choices = fieldKeyChoices(fields);
    const props = {
      fieldKey: {
        label: "Field",
        required: true,
        resolver: {
          type: "dynamic",
          listItems: () => ({ data: choices }),
          prompt: () => ({
            type: "list",
            message: "Select field:",
            choices
          })
        }
      },
      operator: {
        label: "Operator",
        required: true,
        resolver: {
          type: "dynamic",
          listItems: () => ({ data: FILTER_OPERATORS }),
          prompt: () => ({
            type: "list",
            message: "Select operator:",
            choices: FILTER_OPERATORS
          })
        }
      },
      value: {
        label: "Value",
        required: false,
        resolver: { type: "static", inputType: "text" }
      }
    };
    return props;
  }
});
var tableFiltersResolver = defineResolver({
  type: "array",
  requireParameters: ["table"],
  minItems: 0,
  items: singleFilterResolver
});
var listTableFieldsRef4 = declareMethod({ id: "listTableFields" });
function fieldKeyChoices2(fields) {
  return fields.flatMap((field) => {
    const components = NESTED_COMPONENTS[field.type];
    if (components) {
      return [...components].map((component) => ({
        label: `${field.name}__${component} (${field.id}, ${field.type})`,
        value: `${field.name}__${component}`
      }));
    }
    return { label: `${field.name} (${field.id})`, value: field.name };
  });
}
var DIRECTION_CHOICES = [
  { label: "Ascending", value: "asc" },
  { label: "Descending", value: "desc" }
];
var tableSortResolver = defineResolver({
  type: "object",
  imports: [listTableFieldsRef4],
  requireParameters: ["table"],
  getProperties: async ({ imports, input }) => {
    const { data: fields } = await imports.listTableFields({
      table: input.table
    });
    const choices = fieldKeyChoices2(fields);
    const props = {
      fieldKey: {
        label: "Field",
        required: true,
        resolver: {
          type: "dynamic",
          listItems: () => ({ data: choices }),
          prompt: () => ({
            type: "list",
            message: "Select field:",
            choices
          })
        }
      },
      direction: {
        label: "Direction",
        required: true,
        resolver: {
          type: "dynamic",
          listItems: () => ({ data: DIRECTION_CHOICES }),
          prompt: () => ({
            type: "list",
            message: "Select direction:",
            choices: DIRECTION_CHOICES
          })
        }
      }
    };
    return props;
  }
});
var GetActionDescription = "Get detailed information about a specific action";
var GetActionSchema = object({
  app: AppPropertySchema,
  actionType: ActionTypePropertySchema,
  action: ActionPropertySchema
}).describe(GetActionDescription).meta({ aliases: { appKey: "app", actionKey: "action" } });
var GetActionSchemaDeprecated = object({
  appKey: AppKeyPropertySchema,
  actionType: ActionTypePropertySchema,
  actionKey: ActionKeyPropertySchema
});
var GetActionInputSchema = union([GetActionSchema, GetActionSchemaDeprecated]).describe(GetActionDescription);
var ListActionsDescription = "List all actions for a specific app";
var ListActionsBaseSchema = object({
  pageSize: number2().min(1).optional().describe("Number of actions per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
});
var ListActionsSchema = object({
  app: AppPropertySchema.describe("App key of actions to list (e.g., 'SlackCLIAPI' or slug like 'github')"),
  actionType: ActionTypePropertySchema.optional().describe("Filter actions by type")
}).merge(ListActionsBaseSchema).describe(ListActionsDescription).meta({ aliases: { appKey: "app" } });
var ListActionsSchemaDeprecated = object({
  appKey: AppKeyPropertySchema.describe("App key of actions to list (e.g., 'SlackCLIAPI' or slug like 'github')"),
  actionType: ActionTypePropertySchema.optional().describe("Filter actions by type")
}).merge(ListActionsBaseSchema);
var ListActionsInputSchema = union([ListActionsSchema, ListActionsSchemaDeprecated]).describe(ListActionsDescription);
var NeedChoicesSchema = object({
  key: string2().optional(),
  label: string2().optional(),
  sample: string2().optional(),
  value: string2().optional()
});
var NeedSchema = object({
  key: string2(),
  alters_custom_fields: boolean2().nullable().optional(),
  capabilities: array(string2()).optional(),
  choices: array(NeedChoicesSchema).optional(),
  computed: boolean2().nullable().optional(),
  custom_field: boolean2().optional(),
  default: string2().optional(),
  depends_on: array(string2()).optional(),
  format: literal("SELECT").optional(),
  from_search: boolean2().optional(),
  from_write: boolean2().optional(),
  help_text: string2().optional(),
  help_text_html: string2().optional(),
  input_format: array(string2()).optional(),
  label: string2().optional(),
  language: string2().optional(),
  parent_key: string2().optional(),
  placeholder: string2().optional(),
  prefill: string2().optional(),
  required: boolean2().optional(),
  searchfill: string2().optional(),
  send_in_json: boolean2().optional(),
  regex: string2().optional(),
  type: _enum([
    "integer",
    "string",
    "text",
    "datetime",
    "boolean",
    "file",
    "decimal",
    "copy",
    "password",
    "dict",
    "code",
    "filter",
    "json"
  ]).optional(),
  list: boolean2().optional()
});
object({
  action_url: string2().optional()
});
var ActionPermissionsSchema = partialRecord(string2(), boolean2());
var ActionSchema = object({
  id: string2().optional(),
  type: _enum([
    "filter",
    "read",
    "read_bulk",
    "run",
    "search",
    "search_and_write",
    "search_or_write",
    "write"
  ]),
  key: string2(),
  name: string2(),
  description: string2(),
  is_important: boolean2().optional(),
  is_hidden: boolean2().optional(),
  selected_api: string2().optional(),
  permissions: ActionPermissionsSchema.optional()
});
var ChoiceSchema = object({
  value: union([string2(), number2()]),
  label: string2()
});
object({
  key: string2(),
  label: string2(),
  type: _enum([
    "string",
    "number",
    "boolean",
    "datetime",
    "file",
    "object",
    "array"
  ]),
  required: boolean2(),
  description: string2().optional(),
  choices: array(ChoiceSchema).optional()
});
object({
  data: array(unknown())
});
var ActionFieldChoiceSchema = object({
  value: union([string2(), number2()]),
  label: string2()
});
object({
  key: string2(),
  label: string2().optional(),
  required: boolean2(),
  type: string2().optional(),
  helpText: string2().optional(),
  helpTextHtml: string2().optional(),
  choices: array(ActionFieldChoiceSchema).optional(),
  default: string2().optional(),
  placeholder: string2().optional(),
  computed: boolean2().optional(),
  customField: boolean2().optional(),
  dependsOn: array(string2()).optional(),
  format: string2().optional(),
  inputFormat: array(string2()).optional()
});
object({
  id: number2(),
  public_id: string2().optional(),
  code: string2(),
  user_id: number2(),
  auto_provisioned: boolean2(),
  first_name: string2(),
  last_name: string2(),
  username: string2(),
  personas: string2(),
  user_generated_personas: string2(),
  last_login: string2(),
  email: string2(),
  email_hash: string2(),
  email_confirmed: boolean2(),
  timezone: string2(),
  photo_url: string2(),
  has_seen_notifications: record(string2(), boolean2().nullable()),
  signup: string2(),
  since_signup: string2(),
  has_activated: boolean2(),
  enable_gz_creator: boolean2(),
  should_see_nps_survey: boolean2(),
  is_developer: boolean2(),
  is_expert: boolean2(),
  tos_agreement: boolean2(),
  should_renew_tos: boolean2(),
  is_gdpr_consented: boolean2(),
  disable_ssl_check: boolean2(),
  identity: number2(),
  summary_schedule: string2(),
  alert_triggers: string2(),
  alert_actions: string2(),
  is_staff: boolean2(),
  is_zt_reviewer: boolean2(),
  is_high_value: boolean2(),
  is_temporary: boolean2(),
  banner_message: string2(),
  enable_totp_2fa: boolean2(),
  viewed_help: record(string2(), boolean2()),
  show_editor_migration_mesaging: boolean2(),
  switches: record(string2(), unknown()),
  organizations: array(record(string2(), unknown()).nullable()),
  primary_organization: record(string2(), unknown()).nullable(),
  has_active_zaps: boolean2(),
  has_google_sso: boolean2(),
  auth_realm: string2(),
  roles: array(object({
    account_id: number2(),
    role: string2()
  }))
});
object({
  age_in_days: string2().optional(),
  api_docs_url: string2().nullable().optional(),
  app_profile_url: string2(),
  banner: string2().optional(),
  categories: array(string2()).optional(),
  canonical_id: string2().optional(),
  current_implementation_id: string2(),
  days_since_last_update: string2().optional(),
  description: string2(),
  external_url: string2(),
  hashtag: string2().optional(),
  id: number2().optional(),
  image: string2().optional(),
  images: string2().optional(),
  integration_overview_html: string2().nullable().optional(),
  internal_id: string2(),
  invite_url: string2().nullable().optional(),
  is_beta: string2().optional(),
  is_built_in: string2().optional(),
  is_featured: string2().optional(),
  is_premium: boolean2().optional(),
  is_public: string2().optional(),
  is_upcoming: string2().optional(),
  learn_more_url: string2(),
  name: string2(),
  popularity: number2(),
  primary_color: string2(),
  request_count: string2().optional(),
  slug: string2(),
  zap_usage_count: number2().nullable().optional()
});
var ServiceSchema = object({
  id: number2().optional(),
  canonical_id: string2().optional(),
  current_implementation_id: string2(),
  name: string2(),
  slug: string2(),
  app_url: string2().optional(),
  learn_more_url: string2().optional(),
  description: string2(),
  primary_color: string2(),
  popularity: number2(),
  image: string2().optional(),
  images: string2().optional()
});
object({
  results: array(ServiceSchema),
  next: string2().nullable().optional(),
  previous: string2().nullable().optional()
});
object({
  selected_api: string2(),
  action: string2(),
  type_of: string2(),
  authentication_id: union([string2(), number2()]).optional(),
  params: record(string2(), unknown()).optional()
});
object({
  success: boolean2(),
  needs: array(NeedSchema).optional(),
  errors: array(string2()).optional(),
  last_fetched_at: string2().optional(),
  schema: record(string2(), unknown()).optional()
});
var ImplementationSchema = object({
  selected_api: string2(),
  app_id: number2().optional(),
  auth_type: string2().optional(),
  auth_fields: string2().optional(),
  actions: array(ActionSchema).optional(),
  is_deprecated: boolean2().optional(),
  is_private_only: boolean2().optional(),
  is_invite_only: boolean2().optional(),
  is_beta: boolean2().optional().default(false),
  is_premium: boolean2().optional().default(false),
  is_hidden: string2().optional(),
  name: string2().optional(),
  slug: string2().optional(),
  images: record(string2(), string2().nullable()).optional(),
  primary_color: string2().optional(),
  secondary_color: string2().optional(),
  current_implementation: string2().optional(),
  other_implementations: string2().optional()
});
object({
  count: number2(),
  next: string2().nullable().optional(),
  previous: string2().nullable().optional(),
  results: array(ImplementationSchema)
});
var NeedChoicesResponseMetaSchema = object({
  page: string2().nullable().optional()
});
var NeedChoicesResponseLinksSchema = object({
  next: string2().nullable().optional(),
  prev: string2().nullable().optional()
});
object({
  selected_api: string2().optional().describe("Something like `SlackAPI` (for Python apps) or `SplitwiseCLIAPI@1.0.0` (for CLI apps). Non-public apps are fine as long as the authed user can access them."),
  authentication_id: union([string2(), number2()]).optional().describe("If the app needs auth, provide an `authentication_id` that has the `selected_api` of the app you want to run. Can be any auth visible to the user (including shared)."),
  params: record(string2(), unknown()).optional().describe("Object that matches the input the node would normally get. Has all the same keys/types as the `needs` of the action."),
  page: number2().optional().default(0),
  prefill: string2().optional().describe("The prefill string to indicate what we're fetching choices for. Likely something like `spreadsheet.id.title`. Must be provided alongside `selected_api` if both `action_id` and `input_field_id` are not."),
  action_id: string2().optional().describe("The id that will be used to lookup the Action for prefill lookup. If provided, `input_field_id` is required, else `prefill` must be provided."),
  input_field_id: string2().optional().describe("The id (key) of the input field (Need) that dynamic choices are being retrieved for. If provided, `action_id` is required, else `prefill` must be provided.")
});
object({
  success: boolean2(),
  choices: array(NeedChoicesSchema).optional(),
  next_page: number2().optional(),
  errors: array(string2()).optional(),
  meta: NeedChoicesResponseMetaSchema.optional(),
  links: NeedChoicesResponseLinksSchema.optional()
});
var ActionItemSchema = ActionSchema.omit({
  type: true,
  name: true,
  selected_api: true
}).extend({
  app_key: string2(),
  app_version: string2().optional(),
  action_type: ActionSchema.shape.type,
  title: string2(),
  type: literal("action")
});
function formatActionItem(item) {
  const details = [{ text: `Type: ${item.action_type}`, style: "accent" }];
  if (item.app_key) {
    details.push({ text: `App: ${item.app_key}`, style: "normal" });
  }
  if (item.description) {
    details.push({ text: item.description, style: "dim" });
  }
  return {
    title: item.title || item.key,
    hint: [item.key, item.id].filter((v) => Boolean(v)),
    description: item.description,
    details
  };
}
var actionItemFormatter = defineFormatter({
  format: ({ item }) => formatActionItem(item)
});
async function fetchAppActions({
  imports,
  app
}) {
  const selectedApi = await imports.manifest.getVersionedImplementationId(app);
  if (!selectedApi) {
    throw new ZapierConfigurationError("No current_implementation_id found for app", { configType: "current_implementation_id" });
  }
  const data = await imports.api.get("/zapier/api/v4/implementations/", {
    searchParams: {
      global: "true",
      public_only: "false",
      selected_apis: selectedApi
    }
  });
  const actions = [];
  for (const implementation of data.results || []) {
    for (const action of implementation.actions ?? []) {
      actions.push(normalizeActionItem({
        ...action,
        selected_api: action.selected_api || implementation.selected_api
      }));
    }
  }
  return { selectedApi, actions };
}
var listActionsPlugin = defineMethod({
  name: "listActions",
  imports: [manifestPluginRef, apiPluginRef],
  categories: ["action"],
  itemType: "Action",
  inputSchema: ListActionsInputSchema,
  outputSchema: ActionItemSchema,
  skipOutputValidation: true,
  formatter: actionItemFormatter,
  output: { type: "list", defaultPageSize: DEFAULT_PAGE_SIZE },
  resolvers: { app: appKeyResolver },
  run: async ({ imports, input, annotate }) => {
    const appKey = "app" in input ? input.app : input.appKey;
    const { selectedApi, actions } = await fetchAppActions({
      imports,
      app: appKey
    });
    annotate({ selectedApi });
    return {
      data: actions.filter((action) => !action.is_hidden && (!input.actionType || action.action_type === input.actionType))
    };
  }
});
var getActionPlugin = defineMethod({
  name: "getAction",
  imports: [listActionsPlugin, manifestPluginRef, apiPluginRef],
  categories: ["action"],
  itemType: "Action",
  inputSchema: GetActionInputSchema,
  outputSchema: ActionItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: actionItemFormatter,
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver
  },
  run: async ({ imports, input }) => {
    const appKey = "app" in input ? input.app : input.appKey;
    const actionKey = "action" in input ? input.action : input.actionKey;
    const { actionType } = input;
    const { actions } = await fetchAppActions({ imports, app: appKey });
    const action = actions.find((candidate) => (candidate.key === actionKey || candidate.id === actionKey) && candidate.action_type === actionType);
    if (action)
      return { data: action };
    throw new ZapierResourceNotFoundError(`Action not found: ${actionKey} with type ${actionType}`, { resourceType: "Action", resourceId: `${actionKey} (${actionType})` });
  }
});
var CreateActionRunSchema = object({
  app: AppPropertySchema,
  actionType: ActionTypePropertySchema,
  action: ActionPropertySchema,
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID (UUID or positive integer). Required if the action needs a connection to authenticate and interact with the service. Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly."),
  inputs: InputsPropertySchema.optional().describe("Input parameters for the action"),
  page: string2().optional().describe("Page to fetch for bulk read actions. Pass the `next_page` a previous run returned to fetch the following page."),
  callbackUrl: string2().url().optional().describe("URL Zapier posts the finished run to, so you do not have to poll for it. Must use HTTPS and resolve to a public host, so a local receiver needs a tunnel. The body matches what `getActionRun` returns. Verify the `Zapier-Callback-Signature` header, and expect the same run to arrive more than once.").meta({ valueHint: "url" })
}).describe("Start an action run and return its ID without waiting for the result. Running an action is asynchronous: this hands back a run ID immediately, and `getActionRun` fetches the outcome. Reach for this pair when you want to start work and collect it later (fan out many runs, hand the ID to another process, survive a restart). `runAction` is the one-call form that starts a run and waits for its result.");
var ActionRunStartedItemSchema = object({
  id: string2().describe("Action run ID. Pass it as the `run` for `getActionRun` to fetch the run's result."),
  implementation_id: string2().describe("Versioned implementation ID the run was started against (e.g. 'SlackCLIAPI@1.21.1'). The versionless app key is the part before the `@`.")
});
var CONTEXT_CACHE_TTL_MILLISECONDS = 60000;
var CONTEXT_CACHE_MAX_SIZE = 500;
var createActionRunPlugin = defineMethod({
  name: "createActionRun",
  imports: [
    connectionsPluginRef,
    manifestPluginRef,
    apiPluginRef,
    getActionPlugin
  ],
  categories: ["action"],
  type: "create",
  itemType: "StartedActionRun",
  inputSchema: CreateActionRunSchema,
  outputSchema: ActionRunStartedItemSchema,
  output: "item",
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsResolver
  },
  setup: () => {
    const cache = /* @__PURE__ */ new Map;
    function evictIfNeeded() {
      if (cache.size < CONTEXT_CACHE_MAX_SIZE) {
        return;
      }
      const now = Date.now();
      let oldestKey;
      let oldestExpiry = Infinity;
      let evictedAny = false;
      for (const [key, entry] of cache) {
        if (now >= entry.expiresAt) {
          cache.delete(key);
          evictedAny = true;
        } else if (entry.expiresAt < oldestExpiry) {
          oldestExpiry = entry.expiresAt;
          oldestKey = key;
        }
      }
      if (!evictedAny && oldestKey) {
        cache.delete(oldestKey);
      }
    }
    async function resolveActionRunContext(options) {
      const { imports, appKey, actionKey, actionType } = options;
      const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
      const implementationId = await getVersionedImplementationId(appKey);
      if (!implementationId) {
        throw new ZapierConfigurationError("No current_implementation_id found for app", { configType: "current_implementation_id" });
      }
      const actionData = await imports.getAction({
        app: appKey,
        action: actionKey,
        actionType
      });
      if (actionData.data.action_type !== actionType) {
        throw new ZapierValidationError(`Action type mismatch: expected ${actionType}, got ${actionData.data.action_type}`);
      }
      return { implementationId, actionId: actionData.data.id };
    }
    function getActionRunContext(options) {
      const contextKey = `${options.appKey}:${options.actionKey}:${options.actionType}`;
      const cached = cache.get(contextKey);
      if (cached && Date.now() < cached.expiresAt) {
        return cached.promise;
      }
      const pending = resolveActionRunContext(options).catch((error) => {
        const current = cache.get(contextKey);
        if (current?.promise === pending) {
          cache.delete(contextKey);
        }
        throw error;
      });
      evictIfNeeded();
      cache.set(contextKey, {
        promise: pending,
        expiresAt: Date.now() + CONTEXT_CACHE_TTL_MILLISECONDS
      });
      return pending;
    }
    return { getActionRunContext };
  },
  run: async ({ imports, input, state, annotate }) => {
    const api = imports.api;
    const {
      app: appKey,
      action: actionKey,
      actionType,
      connection,
      inputs = {},
      page,
      callbackUrl
    } = input;
    const connectionId = await resolveConnectionId({
      connection,
      resolveConnection: imports.connections.resolveConnection
    });
    const { implementationId, actionId } = await state.getActionRunContext({
      imports,
      appKey,
      actionKey,
      actionType
    });
    annotate({ selectedApi: implementationId });
    const runRequestData = {
      selected_api: implementationId,
      action_id: actionId,
      action_key: actionKey,
      action_type: actionType,
      inputs
    };
    if (connectionId != null) {
      runRequestData.authentication_id = connectionId;
    }
    if (page) {
      runRequestData.page = page;
    }
    if (callbackUrl) {
      runRequestData.callback_url = callbackUrl;
    }
    const runData = await api.post(ACTION_RUNS_PATH, { data: runRequestData }, {
      approvalContext: () => buildActionRunContext({
        selected_api: implementationId,
        action_type: actionType,
        action_key: actionKey,
        connection_id: connectionId != null ? String(connectionId) : undefined,
        inputs
      })
    });
    return {
      data: {
        id: runData.data.id,
        implementation_id: implementationId
      }
    };
  }
});
function actionRunPath(run) {
  return `${ACTION_RUNS_PATH}/${encodeURIComponent(run)}`;
}
function actionRunPayload(body) {
  return body?.data;
}
function isActionRunPending(body) {
  return actionRunPayload(body)?.status === "waiting";
}
var runActionPlugin = defineMethod({
  name: "runAction",
  imports: [apiPluginRef, connectionsPluginRef, createActionRunPlugin],
  categories: ["action"],
  itemType: "ActionResult",
  inputSchema: RunActionInputSchema,
  outputSchema: ActionResultItemSchema,
  skipOutputValidation: true,
  formatter: actionResultItemFormatter,
  output: "list",
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsResolver
  },
  run: async ({ imports, input, annotate }) => {
    const appKey = "app" in input ? input.app : input.appKey;
    const actionKey = "action" in input ? input.action : input.actionKey;
    const {
      actionType,
      connectionId,
      connection,
      authenticationId,
      inputs = {},
      cursor
    } = input;
    const timeoutMilliseconds = (input.timeoutSeconds != null ? input.timeoutSeconds * 1000 : input.timeoutMs) ?? DEFAULT_ACTION_TIMEOUT_MILLISECONDS;
    const resolvedConnectionId = await resolveConnectionId({
      connectionId,
      connection,
      authenticationId,
      resolveConnection: imports.connections.resolveConnection
    });
    const { data: started } = await imports.createActionRun({
      app: appKey,
      actionType,
      action: actionKey,
      connection: resolvedConnectionId,
      inputs,
      page: cursor
    });
    annotate({ selectedApi: started.implementation_id });
    const run = await imports.api.poll(actionRunPath(started.id), {
      resource: { type: "run", id: started.id },
      successStatus: 200,
      pendingStatus: 202,
      timeoutMilliseconds,
      isPending: isActionRunPending,
      resultExtractor: (body) => actionRunPayload(body) ?? {}
    });
    const errors = run.errors ?? [];
    if (errors.length > 0) {
      const errorMessage2 = errors.map((error) => error.detail || error.title || "Unknown error").join("; ");
      throw new ZapierActionError(`Action execution failed: ${errorMessage2}`, {
        appKey,
        actionKey,
        errors: errors.map((error) => ({
          status: 200,
          code: error.code ?? "unknown",
          title: error.title ?? "",
          detail: error.detail ?? ""
        }))
      });
    }
    return {
      data: run.results ?? [],
      meta: { id: started.id },
      nextCursor: run.next_page != null ? String(run.next_page) : undefined
    };
  }
});
function resolveProxyConnection({
  providedConnectionId,
  providedConnection,
  providedAuthenticationId,
  pinnedAuthId,
  pinnedConnection
}) {
  const hasDirectId = providedConnectionId != null || providedAuthenticationId != null;
  if (hasDirectId && providedConnection != null) {
    throw new ZapierValidationError("Cannot specify both connectionId/authenticationId and connection. Use connectionId for a direct ID, or connection for an alias or numeric ID.");
  }
  const hasPerCall = providedConnectionId != null || providedConnection != null || providedAuthenticationId != null;
  let finalConnectionId;
  let finalConnection;
  if (hasPerCall) {
    finalConnectionId = providedConnectionId ?? providedAuthenticationId;
    finalConnection = finalConnectionId != null ? undefined : providedConnection;
  } else {
    finalConnectionId = pinnedAuthId;
    finalConnection = pinnedAuthId != null ? undefined : pinnedConnection;
  }
  return { connectionId: finalConnectionId, connection: finalConnection };
}
function createActionFunction(appKey, actionType, actionKey, imports, pinnedAuthId, pinnedConnection) {
  return (actionOptions = {}) => {
    const {
      inputs,
      connectionId: providedConnectionId,
      connection: providedConnection,
      authenticationId: providedAuthenticationId,
      timeoutSeconds,
      timeoutMs
    } = actionOptions;
    const { connectionId, connection } = resolveProxyConnection({
      providedConnectionId,
      providedConnection,
      providedAuthenticationId,
      pinnedAuthId,
      pinnedConnection
    });
    return imports.runAction({
      app: appKey,
      actionType,
      action: actionKey,
      inputs,
      connection: connectionId ?? connection,
      timeoutSeconds,
      timeoutMs
    });
  };
}
function createActionTypeProxy(appKey, actionType, imports, pinnedAuthId, pinnedConnection) {
  if (actionType === "fetch") {
    return async (url, init) => {
      const { connectionId, connection } = resolveProxyConnection({
        providedConnectionId: init?.connectionId,
        providedConnection: init?.connection,
        providedAuthenticationId: init?.authenticationId,
        pinnedAuthId,
        pinnedConnection
      });
      if (connectionId == null && connection == null) {
        throw new ZapierValidationError(`Connection is required for fetch. Either use the factory pattern: sdk.apps.${appKey}({ connectionId }).fetch(...) or provide connectionId/connection in the fetch call.`);
      }
      return imports.fetch(url, {
        ...init,
        connection: connectionId ?? connection
      });
    };
  }
  return new Proxy({}, {
    get(_, actionKey) {
      if (typeof actionKey === "string") {
        return createActionFunction(appKey, actionType, actionKey, imports, pinnedAuthId, pinnedConnection);
      }
      return;
    }
  });
}
function createPinnedAppProxy(appKey, imports, pinnedAuthId, pinnedConnection) {
  return new Proxy({}, {
    get(_, actionType) {
      if (typeof actionType === "string") {
        return createActionTypeProxy(appKey, actionType, imports, pinnedAuthId, pinnedConnection);
      }
      return;
    }
  });
}
function createAppProxy(appKey, imports) {
  const appFactory = (factoryOptions) => {
    const resolvedConnectionId = factoryOptions.connectionId ?? factoryOptions.authenticationId;
    const resolvedConnection = factoryOptions.connection;
    if (resolvedConnectionId != null && resolvedConnection != null) {
      throw new ZapierValidationError("Cannot specify both connectionId/authenticationId and connection. Use connectionId for a direct ID, or connection for an alias or numeric ID.");
    }
    return createPinnedAppProxy(appKey, imports, resolvedConnectionId, resolvedConnection);
  };
  return new Proxy(appFactory, {
    get(_, actionType) {
      if (typeof actionType === "string") {
        return createActionTypeProxy(appKey, actionType, imports);
      }
      return;
    }
  });
}
function createAppsProxy(imports) {
  const appsProxy = new Proxy({}, {
    get(_, prop) {
      if (typeof prop === "string") {
        return createAppProxy(prop, imports);
      }
      return;
    }
  });
  return appsProxy;
}
var appsPlugin = defineProperty({
  name: "apps",
  imports: [fetchPlugin2, runActionPlugin],
  setup: ({ imports }) => createAppsProxy(imports),
  get: ({ state }) => state,
  dynamicMembers: [
    {
      path: ["apps", { param: "appKey" }],
      categories: ["app"],
      packages: ["sdk"],
      type: "function",
      inputSchema: AppFactoryInputSchema,
      returnType: "AppProxy"
    },
    {
      path: [
        "apps",
        { param: "appKey" },
        { param: "actionType" },
        { param: "actionKey" }
      ],
      categories: ["app"],
      packages: ["sdk"],
      type: "list",
      inputSchema: ActionExecutionInputSchema,
      itemType: "ActionResult",
      outputSchema: ActionResultItemSchema
    }
  ]
});
var ListAppsSchema = ListAppsQuerySchema.omit({
  offset: true,
  app_keys: true,
  page_size: true
}).extend({
  apps: AppsPropertySchema.optional().describe("Filter apps by app keys (e.g., 'SlackCLIAPI' or slug like 'github')"),
  appKeys: array(string2()).optional().describe("Filter apps by app keys (e.g., 'SlackCLIAPI' or slug like 'github')").meta({ deprecated: true }),
  pageSize: number2().min(1).optional().describe("Number of apps per page. The upstream API may cap this and reject values above its limit."),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("List all available apps with optional filtering");
var AppItemSchema2 = AppItemSchema;
var RawImplementationMetaLookupSchema = ImplementationMetaSchema2.extend({
  banner: string2().nullish(),
  auth_type: string2().nullish(),
  description: string2().nullish(),
  primary_color: string2().nullish(),
  secondary_color: string2().nullish(),
  classification: string2().nullish(),
  api_docs_url: string2().nullish(),
  image: string2().nullish(),
  visibility: string2().nullish(),
  age_in_days: preprocess((value) => value === "" ? undefined : value, number2().optional()),
  version: preprocess((value) => value ?? undefined, string2().optional())
});
var RawImplementationsMetaLookupResponseSchema = ImplementationsMetaResponseSchema2.extend({
  results: array(RawImplementationMetaLookupSchema)
});
var RawImplementationsMetaSearchResponseSchema = object({
  results: array(object({ id: string2() }))
});
var appItemFormatter = defineFormatter({
  format: ({ item }) => ({
    title: item.title,
    hint: getAppKeyList(item),
    description: item.description,
    details: []
  })
});
var RANK = {
  CASE_SENSITIVE_EQUAL: 7,
  EQUAL: 6,
  STARTS_WITH: 5,
  WORD_STARTS_WITH: 4,
  CONTAINS: 3,
  ACRONYM: 2,
  FUZZY: 1,
  NO_MATCH: 0
};
var SEARCH_FIELDS = ["slug", "title"];
var ACRONYM_DELIMITERS = /* @__PURE__ */ new Set([" ", "-"]);
function foldAccents(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function getAcronym(value) {
  let acronym = "";
  let previousWasDelimiter = true;
  for (let index = 0;index < value.length; index += 1) {
    const char = value.charAt(index);
    const isDelimiter = ACRONYM_DELIMITERS.has(char);
    if (previousWasDelimiter && !isDelimiter) {
      acronym += char;
    }
    previousWasDelimiter = isDelimiter;
  }
  return acronym;
}
function getClosenessRank(testValue, term) {
  const firstMatchEnd = testValue.indexOf(term[0]) + 1;
  if (firstMatchEnd === 0) {
    return RANK.NO_MATCH;
  }
  let cursor = firstMatchEnd;
  for (let i = 1;i < term.length; i++) {
    cursor = testValue.indexOf(term[i], cursor) + 1;
    if (cursor === 0) {
      return RANK.NO_MATCH;
    }
  }
  return RANK.FUZZY + 1 / (cursor - firstMatchEnd);
}
function getMatchRank(testValue, term) {
  const testFolded = foldAccents(testValue);
  if (term.folded.length > testFolded.length) {
    return RANK.NO_MATCH;
  }
  if (testFolded === term.folded) {
    return RANK.CASE_SENSITIVE_EQUAL;
  }
  const testLower = testFolded.toLowerCase();
  if (testLower === term.lowercase) {
    return RANK.EQUAL;
  }
  if (testLower.startsWith(term.lowercase)) {
    return RANK.STARTS_WITH;
  }
  if (testLower.includes(` ${term.lowercase}`)) {
    return RANK.WORD_STARTS_WITH;
  }
  if (testLower.includes(term.lowercase)) {
    return RANK.CONTAINS;
  }
  if (term.lowercase.length === 1) {
    return RANK.NO_MATCH;
  }
  if (getAcronym(testLower).includes(term.lowercase)) {
    return RANK.ACRONYM;
  }
  return getClosenessRank(testLower, term.lowercase);
}
function rankApp(app, term) {
  const firstRankedValue = app[SEARCH_FIELDS[0]];
  let bestRank = getMatchRank(firstRankedValue, term);
  let bestFieldPriority = 0;
  let bestRankedValue = firstRankedValue;
  for (let fieldPriority = 1;fieldPriority < SEARCH_FIELDS.length; fieldPriority += 1) {
    const rankedValue = app[SEARCH_FIELDS[fieldPriority]];
    const rank = getMatchRank(rankedValue, term);
    if (rank > bestRank) {
      bestRank = rank;
      bestFieldPriority = fieldPriority;
      bestRankedValue = rankedValue;
    }
  }
  return {
    app,
    rank: bestRank,
    fieldPriority: bestFieldPriority,
    rankedValue: bestRankedValue
  };
}
var TIE_BREAK_COLLATOR = new Intl.Collator("en-US");
function compareRanked(a, b) {
  if (a.rank !== b.rank) {
    return b.rank - a.rank;
  }
  if (a.fieldPriority !== b.fieldPriority) {
    return a.fieldPriority - b.fieldPriority;
  }
  return TIE_BREAK_COLLATOR.compare(a.rankedValue, b.rankedValue);
}
function prioritizeSearchResults({
  apps,
  search
}) {
  const foldedSearch = foldAccents(search);
  const term = {
    folded: foldedSearch,
    lowercase: foldedSearch.toLowerCase()
  };
  const matches = [];
  const nonMatches = [];
  for (const app of apps) {
    const ranked = rankApp(app, term);
    if (ranked.rank > RANK.NO_MATCH) {
      matches.push(ranked);
    } else {
      nonMatches.push(app);
    }
  }
  matches.sort(compareRanked);
  return [...matches.map(({ app }) => app), ...nonMatches];
}
async function augmentWithSearchResults({
  imports,
  searchTerm,
  implementationIds
}) {
  const rawResponse = await imports.api.get("/zapier/api/v4/implementations-meta/search/", { searchParams: { term: searchTerm } });
  const { results } = createValidator(RawImplementationsMetaSearchResponseSchema, { adaptError: imports.coreOptions?.adaptError })(rawResponse);
  const implementationNameSet = new Set(implementationIds.map((id) => {
    const [name] = splitVersionedKey(id);
    return name;
  }));
  const additionalIds = [];
  for (const { id } of results) {
    const [implementationName] = splitVersionedKey(id);
    if (!implementationNameSet.has(implementationName)) {
      implementationNameSet.add(implementationName);
      additionalIds.push(id);
    }
  }
  return [...implementationIds, ...additionalIds];
}
async function fetchListApps({
  imports,
  input,
  implementationIds: initialImplementationIds
}) {
  const pageSize = input.pageSize ?? DEFAULT_PAGE_SIZE;
  let implementationIds = initialImplementationIds;
  if (input.search) {
    implementationIds = await augmentWithSearchResults({
      imports,
      searchTerm: input.search,
      implementationIds
    });
  }
  if (implementationIds.length === 0 && input.search) {
    return {
      data: [],
      links: { next: null },
      meta: {
        count: 0,
        limit: pageSize,
        offset: input.cursor ? parseInt(input.cursor) : 0
      }
    };
  }
  const searchParams = {
    limit: pageSize.toString()
  };
  if (implementationIds.length === 0) {
    searchParams.latest_only = "true";
    searchParams.selected_apis = "";
  } else {
    searchParams.selected_apis = implementationIds.join(",");
  }
  if (input.cursor) {
    searchParams.offset = input.cursor;
  }
  const rawResponse = await imports.api.get("/zapier/api/v4/implementations-meta/lookup/", { searchParams });
  const data = createValidator(RawImplementationsMetaLookupResponseSchema, {
    adaptError: imports.coreOptions?.adaptError
  })(rawResponse);
  let apps = data.results.map((app) => normalizeAppItem({ app }));
  if (input.search) {
    try {
      apps = prioritizeSearchResults({ apps, search: input.search });
    } catch (error) {
      createDebugLogger(imports.sdkOptions?.debug ?? false)("listApps search-result ranking failed; preserving API order", error);
    }
  }
  return {
    data: apps,
    links: { next: data.next },
    meta: {
      count: apps.length,
      limit: pageSize,
      offset: input.cursor ? parseInt(input.cursor) : 0
    }
  };
}
var listAppsPlugin = defineMethod({
  name: "listApps",
  imports: [
    manifestPluginRef,
    apiPluginRef,
    sdkOptionsPluginRef,
    coreOptionsPluginRef
  ],
  categories: ["app"],
  itemType: "App",
  inputSchema: ListAppsSchema,
  outputSchema: AppItemSchema2,
  skipOutputValidation: true,
  formatter: appItemFormatter,
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  run: async ({ imports, input }) => {
    const resolveAppKeys2 = imports.manifest.resolveAppKeys;
    const appKeys = input.apps ?? input.appKeys ?? [];
    const appLocators = await resolveAppKeys2({ appKeys: [...appKeys] });
    const implementationNameToLocator = {};
    for (const locator of appLocators) {
      implementationNameToLocator[locator.implementationName] = [
        ...implementationNameToLocator[locator.implementationName] ?? [],
        locator
      ];
    }
    const duplicatedLookupAppKeys = Object.keys(implementationNameToLocator).filter((key) => implementationNameToLocator[key].length > 1).map((key) => implementationNameToLocator[key]).flat().map((locator) => locator.lookupAppKey);
    if (duplicatedLookupAppKeys.length > 0) {
      throw new Error(`Duplicate lookup app keys found: ${duplicatedLookupAppKeys.join(", ")}`);
    }
    if (appKeys.length > 0 && appLocators.length === 0 && !input.search) {
      return {
        data: [],
        links: { next: null },
        meta: { count: 0, limit: 0, offset: 0 }
      };
    }
    const implementationIds = appLocators.map((locator) => {
      const version = locator.version || "latest";
      return `${locator.implementationName}@${version}`;
    });
    return fetchListApps({ imports, input, implementationIds });
  }
});
var ListInputFieldsDescription = "Get the input fields required for a specific action";
var ListActionInputFieldsBaseSchema = object({
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID (UUID or positive integer). Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly. Mutually exclusive with connectionId."),
  connectionId: ConnectionIdPropertySchema.nullable().optional().describe("Connection ID to use when listing input fields. Required if the action needs a connection to determine available fields.").meta({ deprecated: true }),
  authenticationId: AuthenticationIdPropertySchema.nullable().optional().meta({ deprecated: true }),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect available fields"),
  pageSize: number2().min(1).optional().describe("Number of input fields per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
});
var ListActionInputFieldsSchema = object({
  app: AppPropertySchema,
  actionType: ActionTypePropertySchema,
  action: ActionPropertySchema
}).merge(ListActionInputFieldsBaseSchema).describe(ListInputFieldsDescription).meta({
  aliases: {
    appKey: "app",
    actionKey: "action",
    connectionId: "connection",
    authenticationId: "connection"
  }
});
var ListActionInputFieldsSchemaDeprecated = object({
  appKey: AppKeyPropertySchema,
  actionType: ActionTypePropertySchema,
  actionKey: ActionKeyPropertySchema
}).merge(ListActionInputFieldsBaseSchema);
var ListActionInputFieldsInputSchema = union([ListActionInputFieldsSchema, ListActionInputFieldsSchemaDeprecated]).describe(ListInputFieldsDescription);
var BaseFieldItemSchema = object({
  type: string2(),
  key: string2()
});
var InputFieldItemSchema = BaseFieldItemSchema.extend({
  type: literal("input_field"),
  default_value: string2(),
  depends_on: array(string2()),
  description: string2(),
  invalidates_input_fields: boolean2(),
  is_required: boolean2(),
  placeholder: string2(),
  title: string2(),
  value_type: string2(),
  format: string2().optional(),
  items: object({ type: string2() }).optional()
});
var InfoFieldItemSchema = BaseFieldItemSchema.extend({
  type: literal("info_field"),
  description: string2(),
  title: string2().optional()
});
var FieldsetItemSchema = BaseFieldItemSchema.extend({
  type: literal("fieldset"),
  title: string2(),
  fields: lazy(() => array(union([
    InputFieldItemSchema,
    InfoFieldItemSchema,
    FieldsetItemSchema
  ])))
});
var RootFieldItemSchema = union([
  InputFieldItemSchema,
  InfoFieldItemSchema,
  FieldsetItemSchema
]);
function formatInputField(item) {
  const details = [];
  const typeInfo = [
    item.value_type && `Type: ${item.value_type}`,
    `Required: ${item.is_required ? "Yes" : "No"}`
  ].filter(Boolean).join(" | ");
  if (typeInfo)
    details.push({ text: typeInfo, style: "dim" });
  if (item.description)
    details.push({ text: item.description, style: "normal" });
  if (item.default_value)
    details.push({ text: `Default: ${item.default_value}`, style: "accent" });
  if (item.placeholder)
    details.push({ text: `Placeholder: ${item.placeholder}`, style: "dim" });
  if (item.depends_on && item.depends_on.length > 0) {
    details.push({
      text: `Depends on: ${item.depends_on.join(", ")}`,
      style: "warning"
    });
  }
  if (item.format)
    details.push({ text: `Format: ${item.format}`, style: "dim" });
  if (item.items)
    details.push({ text: `Items type: ${item.items.type}`, style: "dim" });
  return {
    title: item.title || item.key,
    key: item.key,
    description: item.description,
    details
  };
}
function formatInfoField(item) {
  return {
    title: item.title || "Info",
    key: item.key,
    description: item.description,
    details: [{ text: item.description, style: "normal" }]
  };
}
function formatRootField(item) {
  if (item.type === "input_field")
    return formatInputField(item);
  if (item.type === "info_field")
    return formatInfoField(item);
  return { title: item.title || item.key, key: item.key, details: [] };
}
var rootFieldItemFormatter = defineFormatter({
  format: ({ item }) => {
    const { key, ...rest } = formatRootField(item);
    return { ...rest, hint: key };
  }
});
async function fetchImplementationNeeds({
  api,
  selectedApi,
  action,
  actionType,
  connectionId,
  inputs
}) {
  const request = {
    selected_api: selectedApi,
    action,
    type_of: actionType,
    params: inputs || {}
  };
  if (connectionId !== null) {
    request.authentication_id = connectionId;
  }
  const response = await api.post("/zapier/api/v4/implementations/needs/", request);
  if (!response.success) {
    throw new ZapierApiError(`Failed to get input fields: ${response.errors?.join(", ") || "Unknown error"}`);
  }
  return response;
}
async function fetchImplementationChoices({
  api,
  actionId,
  inputFieldId,
  connectionId,
  inputs,
  page
}) {
  const request = {
    action_id: actionId,
    input_field_id: inputFieldId,
    page,
    params: inputs || {}
  };
  if (connectionId !== null) {
    request.authentication_id = connectionId;
  }
  const response = await api.post("/zapier/api/v4/implementations/choices/", request);
  if (!response.success) {
    throw new ZapierApiError(`Failed to get input field choices: ${response.errors?.join(", ") || "Unknown error"}`);
  }
  return response;
}
function getInputFieldTypeFromNeed(need) {
  if (need.list) {
    return "ARRAY";
  }
  const typeMap = {
    string: "STRING",
    decimal: "NUMBER",
    integer: "INTEGER",
    boolean: "BOOLEAN",
    dict: "OBJECT"
  };
  return typeMap[need.type || ""] || "STRING";
}
function getInputFieldFormatFromNeed(need) {
  if (need.prefill || need.choices) {
    return "SELECT";
  }
  const formatMap = {
    text: "MULTILINE",
    datetime: "DATETIME",
    file: "FILE",
    password: "PASSWORD",
    code: "CODE"
  };
  return formatMap[need.type || ""];
}
function getItemsTypeFromNeed(need) {
  if (!need.list) {
    return;
  }
  const typeMap = {
    string: "STRING",
    decimal: "NUMBER",
    integer: "INTEGER",
    boolean: "BOOLEAN",
    dict: "OBJECT"
  };
  return typeMap[need.type || ""] || "STRING";
}
function transformNeedToInputFieldItem(need) {
  const itemsType = getItemsTypeFromNeed(need);
  return {
    type: "input_field",
    key: need.key,
    default_value: need.default || "",
    depends_on: need.depends_on || [],
    description: need.help_text || "",
    invalidates_input_fields: need.alters_custom_fields || false,
    is_required: need.required || false,
    placeholder: need.placeholder || "",
    title: need.label || "",
    value_type: getInputFieldTypeFromNeed(need),
    format: getInputFieldFormatFromNeed(need),
    items: itemsType ? { type: itemsType } : undefined
  };
}
function transformNeedToInfoFieldItem(need) {
  return {
    type: "info_field",
    key: need.key,
    description: need.help_text || "",
    title: need.label
  };
}
function transformNeedsToFields(needs) {
  const rootFields = [];
  const fieldsetMap = /* @__PURE__ */ new Map;
  for (const need of needs) {
    if (need.computed) {
      continue;
    }
    if (need.parent_key) {
      let fieldset = fieldsetMap.get(need.parent_key);
      if (!fieldset) {
        fieldset = {
          type: "fieldset",
          key: need.parent_key,
          title: toTitleCase(need.parent_key),
          fields: []
        };
        fieldsetMap.set(need.parent_key, fieldset);
        rootFields.push(fieldset);
      }
      if (need.type === "copy" && need.help_text) {
        fieldset.fields.push(transformNeedToInfoFieldItem(need));
      } else {
        fieldset.fields.push(transformNeedToInputFieldItem(need));
      }
    } else {
      if (need.type === "copy" && need.help_text) {
        rootFields.push(transformNeedToInfoFieldItem(need));
      } else {
        rootFields.push(transformNeedToInputFieldItem(need));
      }
    }
  }
  return rootFields;
}
var listActionInputFieldsPlugin = defineMethod({
  name: "listActionInputFields",
  imports: [
    connectionsPluginRef,
    manifestPluginRef,
    apiPluginRef,
    getActionPlugin
  ],
  categories: ["action"],
  itemType: "RootField",
  inputSchema: ListActionInputFieldsInputSchema,
  outputSchema: RootFieldItemSchema,
  skipOutputValidation: true,
  formatter: rootFieldItemFormatter,
  output: { type: "list", defaultPageSize: DEFAULT_PAGE_SIZE },
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsAllOptionalResolver
  },
  run: async ({
    imports,
    input,
    annotate
  }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const resolveConnection = imports.connections.resolveConnection;
    const appKey = "app" in input ? input.app : input.appKey;
    const actionKey = "action" in input ? input.action : input.actionKey;
    const { actionType, connection, connectionId, authenticationId, inputs } = input;
    const resolvedConnectionId = await resolveConnectionId({
      connection,
      connectionId,
      authenticationId,
      resolveConnection
    });
    const selectedApi = await getVersionedImplementationId(appKey);
    if (!selectedApi) {
      throw new ZapierConfigurationError("No current_implementation_id found for app", { configType: "current_implementation_id" });
    }
    annotate({ selectedApi });
    const { data: action } = await imports.getAction({
      app: appKey,
      actionType,
      action: actionKey
    });
    const needsData = await fetchImplementationNeeds({
      api,
      selectedApi,
      action: action.key,
      actionType,
      connectionId: resolvedConnectionId ?? null,
      inputs
    });
    return { data: transformNeedsToFields(needsData.needs || []) };
  }
});
var InputFieldChoiceItemSchema = NeedChoicesSchema;
var ListActionInputFieldChoicesDescription = "Get the available choices for a dynamic dropdown input field";
var ListActionInputFieldChoicesBaseSchema = object({
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID (UUID or positive integer). Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly. Mutually exclusive with connectionId."),
  connectionId: ConnectionIdPropertySchema.nullable().optional().describe("Connection ID to use when listing available field choices. Required if the action needs a connection to populate dynamic dropdown options.").meta({ deprecated: true }),
  authenticationId: AuthenticationIdPropertySchema.nullable().optional().meta({ deprecated: true }),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect available choices"),
  page: number2().int().min(0).optional().describe("Page number for paginated results"),
  pageSize: number2().min(1).optional().describe("Number of choices per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
});
var ListActionInputFieldChoicesSchema = object({
  app: AppPropertySchema,
  actionType: ActionTypePropertySchema,
  action: ActionPropertySchema,
  inputField: InputFieldPropertySchema
}).merge(ListActionInputFieldChoicesBaseSchema).describe(ListActionInputFieldChoicesDescription).meta({
  aliases: {
    appKey: "app",
    actionKey: "action",
    inputFieldKey: "inputField",
    connectionId: "connection",
    authenticationId: "connection"
  }
});
var ListActionInputFieldChoicesSchemaDeprecated = object({
  appKey: AppKeyPropertySchema,
  actionType: ActionTypePropertySchema,
  actionKey: ActionKeyPropertySchema,
  inputFieldKey: string2().min(1).describe("Input field key to get choices for.")
}).merge(ListActionInputFieldChoicesBaseSchema);
var ListActionInputFieldChoicesInputSchema = union([
  ListActionInputFieldChoicesSchema,
  ListActionInputFieldChoicesSchemaDeprecated
]).describe(ListActionInputFieldChoicesDescription);
function formatInputFieldChoice(item) {
  const title = item.label || item.key || "Choice";
  const details = [];
  if (item.sample && item.sample !== item.key) {
    details.push({ text: `Sample: ${item.sample}`, style: "dim" });
  }
  if (item.value && item.value !== item.key) {
    details.push({ text: `Value: ${item.value}`, style: "normal" });
  }
  return { title, details };
}
var inputFieldChoiceItemFormatter = defineFormatter({
  format: ({ item }) => {
    const base = formatInputFieldChoice(item);
    return { title: base.title, hint: item.key, details: base.details };
  }
});
function transformNeedChoicesToInputFieldChoiceItem(choice) {
  return {
    key: choice.key,
    label: choice.label,
    sample: choice.sample,
    value: choice.value
  };
}
var listActionInputFieldChoicesPlugin = defineMethod({
  name: "listActionInputFieldChoices",
  imports: [
    connectionsPluginRef,
    manifestPluginRef,
    apiPluginRef,
    getActionPlugin
  ],
  categories: ["action"],
  itemType: "InputFieldChoice",
  inputSchema: ListActionInputFieldChoicesInputSchema,
  outputSchema: InputFieldChoiceItemSchema,
  skipOutputValidation: true,
  formatter: inputFieldChoiceItemFormatter,
  output: { type: "list", defaultPageSize: DEFAULT_PAGE_SIZE },
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputField: inputFieldKeyResolver,
    inputs: inputsAllOptionalResolver
  },
  run: async ({
    imports,
    input,
    annotate
  }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const resolveConnection = imports.connections.resolveConnection;
    const appKey = "app" in input ? input.app : input.appKey;
    const actionKey = "action" in input ? input.action : input.actionKey;
    const inputFieldKey = "inputField" in input ? input.inputField : input.inputFieldKey;
    const {
      actionType,
      connection,
      connectionId,
      authenticationId,
      inputs,
      page,
      cursor
    } = input;
    const resolvedConnectionId = await resolveConnectionId({
      connection,
      connectionId,
      authenticationId,
      resolveConnection
    });
    const selectedApi = await getVersionedImplementationId(appKey);
    if (!selectedApi) {
      throw new ZapierConfigurationError("No current_implementation_id found for app", { configType: "current_implementation_id" });
    }
    annotate({ selectedApi });
    const { data: action } = await imports.getAction({
      app: appKey,
      actionType,
      action: actionKey
    });
    const needsData = await fetchImplementationNeeds({
      api,
      selectedApi,
      action: action.key,
      actionType,
      connectionId: resolvedConnectionId ?? null,
      inputs
    });
    const targetNeed = needsData.needs?.find((need) => need.key === inputFieldKey);
    if (targetNeed?.choices && targetNeed.choices.length > 0) {
      return {
        data: targetNeed.choices.map(transformNeedChoicesToInputFieldChoiceItem)
      };
    }
    if (!action.id) {
      throw new ZapierApiError(`Action ${actionKey} does not have an ID - cannot retrieve input field choices`);
    }
    const requestPage = cursor ? parseInt(cursor, 10) : page ?? 0;
    const choicesData = await fetchImplementationChoices({
      api,
      actionId: action.id,
      inputFieldId: inputFieldKey,
      connectionId: resolvedConnectionId ?? null,
      inputs,
      page: requestPage
    });
    const choices = (choicesData.choices || []).map(transformNeedChoicesToInputFieldChoiceItem);
    let nextCursor;
    if (choicesData.next_page != null) {
      nextCursor = choicesData.next_page.toString();
    } else if (choicesData.links?.next) {
      try {
        const nextUrl = new URL(choicesData.links.next);
        const nextPage = nextUrl.searchParams.get("page");
        if (nextPage) {
          nextCursor = nextPage;
        }
      } catch {}
    }
    return { data: choices, nextCursor };
  }
});
var GetActionInputFieldsSchemaDescription = "Get the JSON Schema representation of input fields for an action. Returns a JSON Schema object describing the structure, types, and validation rules for the action's input parameters.";
var GetActionInputFieldsSchemaBaseSchema = object({
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID (UUID or positive integer). Strings that match a key in the connections map are resolved against it; otherwise the value is used as a connection ID directly. Mutually exclusive with connectionId."),
  connectionId: ConnectionIdPropertySchema.nullable().optional().describe("Connection ID to use when fetching the schema. Required if the action needs a connection to determine available fields.").meta({ deprecated: true }),
  authenticationId: AuthenticationIdPropertySchema.nullable().optional().describe("Authentication ID to use when fetching the schema. Required if the action needs a connection to determine available fields.").meta({ deprecated: true }),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect the schema (e.g., when fields depend on other field values)")
});
var GetActionInputFieldsSchemaSchema = object({
  app: AppPropertySchema.describe("App key (e.g., 'SlackCLIAPI' or slug like 'github') to get the input schema for"),
  actionType: ActionTypePropertySchema.describe("Action type that matches the action's defined type"),
  action: ActionPropertySchema.describe("Action key to get the input schema for")
}).merge(GetActionInputFieldsSchemaBaseSchema).describe(GetActionInputFieldsSchemaDescription).meta({
  aliases: {
    appKey: "app",
    actionKey: "action",
    connectionId: "connection",
    authenticationId: "connection"
  }
});
var GetActionInputFieldsSchemaSchemaDeprecated = object({
  appKey: AppKeyPropertySchema.describe("App key (e.g., 'SlackCLIAPI' or slug like 'github') to get the input schema for"),
  actionType: ActionTypePropertySchema.describe("Action type that matches the action's defined type"),
  actionKey: ActionKeyPropertySchema.describe("Action key to get the input schema for")
}).merge(GetActionInputFieldsSchemaBaseSchema);
var GetActionInputFieldsSchemaInputSchema = union([
  GetActionInputFieldsSchemaSchema,
  GetActionInputFieldsSchemaSchemaDeprecated
]).describe(GetActionInputFieldsSchemaDescription);
var getActionInputFieldsSchemaPlugin = defineMethod({
  name: "getActionInputFieldsSchema",
  imports: [
    connectionsPluginRef,
    manifestPluginRef,
    apiPluginRef,
    getActionPlugin
  ],
  categories: ["action"],
  itemType: "InputSchema",
  inputSchema: GetActionInputFieldsSchemaInputSchema,
  output: "item",
  resolvers: {
    app: appKeyResolver,
    actionType: actionTypeResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsAllOptionalResolver
  },
  run: async ({
    imports,
    input,
    annotate
  }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const resolveConnection = imports.connections.resolveConnection;
    const appKey = "app" in input ? input.app : input.appKey;
    const actionKey = "action" in input ? input.action : input.actionKey;
    const { actionType, connection, connectionId, authenticationId, inputs } = input;
    const resolvedConnectionId = await resolveConnectionId({
      connection,
      connectionId,
      authenticationId,
      resolveConnection
    });
    const selectedApi = await getVersionedImplementationId(appKey);
    if (!selectedApi) {
      throw new ZapierConfigurationError("No current_implementation_id found for app", { configType: "current_implementation_id" });
    }
    annotate({ selectedApi });
    const { data: action } = await imports.getAction({
      app: appKey,
      actionType,
      action: actionKey
    });
    const needsData = await fetchImplementationNeeds({
      api,
      selectedApi,
      action: action.key,
      actionType,
      connectionId: resolvedConnectionId ?? null,
      inputs
    });
    return { data: needsData.schema || {} };
  }
});
var ListConnectionsQuerySchema2 = ListConnectionsQuerySchema.omit({
  offset: true,
  app_key: true,
  connection_ids: true,
  account_id: true,
  is_expired: true,
  page_size: true
}).extend({
  app: AppPropertySchema.optional().describe("App key of connections to list (e.g., 'SlackCLIAPI' or slug like 'github')"),
  appKey: AppKeyPropertySchema.optional().describe("App key of connections to list (e.g., 'SlackCLIAPI' or slug like 'github')").meta({ deprecated: true }),
  connections: ConnectionsPropertySchema.optional().describe("List of connection IDs to filter by"),
  connectionIds: array(string2()).optional().describe("List of connection IDs to filter by").meta({ deprecated: true }),
  authenticationIds: array(string2()).optional().describe("List of authentication IDs to filter by (deprecated, use connections)").meta({ deprecated: true }),
  account: string2().optional().describe("Account to filter by"),
  accountId: string2().optional().describe("Account ID to filter by").meta({ deprecated: true }),
  includeShared: boolean2().optional().describe("Include connections shared with you. By default, only your own connections are returned (owner=me). Set to true to also include shared connections."),
  status: _enum(["active", "expired", "all"]).optional().describe("Filter connections by expiry: 'active' (default) returns only non-expired connections, 'expired' only expired ones, and 'all' returns both."),
  isExpired: boolean2().optional().describe("Filter by expired status").meta({
    deprecated: true,
    deprecationMessage: "Use --status expired instead to show only expired connections, or --status all for both."
  }),
  expired: boolean2().optional().describe("Show only expired connections (default: only non-expired connections are returned)").meta({
    deprecated: true,
    deprecationMessage: "Use --status expired instead to show only expired connections, or --status all for both."
  }),
  pageSize: number2().min(1).optional().describe("Number of connections per page. The upstream API may cap this and reject values above its limit."),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("List available connections with optional filtering");
function formatConnectionItem(item) {
  const details = [];
  const appKey = item.app_key ?? "unknown";
  details.push({
    text: item.slug ? `App: ${appKey} | App Slug: ${item.slug}` : `App: ${appKey}`,
    style: "accent"
  });
  if (item.identifier) {
    details.push({
      text: `Identifier: ${item.identifier}`,
      style: "accent"
    });
  }
  details.push({
    text: `Account: ${item.account_id} | Private: ${item.is_private} | Shared: ${item.shared_with_all}`,
    style: "dim"
  });
  if (item.marked_stale_at) {
    details.push({
      text: `Warning: Marked stale: ${new Date(item.marked_stale_at).toLocaleDateString()}`,
      style: "warning"
    });
  }
  return {
    title: item.title || `Connection ${item.id}`,
    hint: item.id?.toString(),
    details
  };
}
var connectionItemFormatter = defineFormatter({
  format: ({ item }) => formatConnectionItem(item)
});
var listConnectionsPlugin = defineMethod({
  name: "listConnections",
  imports: [
    connectionsPluginRef,
    apiPluginRef,
    manifestPluginRef,
    capabilitiesPluginRef,
    coreOptionsPluginRef
  ],
  categories: ["connection"],
  itemType: "Connection",
  inputSchema: ListConnectionsQuerySchema2,
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  formatter: connectionItemFormatter,
  resolvers: { app: appKeyResolver },
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  run: async ({
    imports,
    input,
    annotate
  }) => {
    const resolveConnection = imports.connections.resolveConnection;
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    if (input.includeShared) {
      await imports.capabilities.checkCapability("canIncludeSharedConnections");
    }
    const searchParams = {};
    searchParams.limit = (input.pageSize ?? DEFAULT_PAGE_SIZE).toString();
    const appKey = input.app ?? input.appKey;
    if (appKey) {
      const implementationId = await getVersionedImplementationId(appKey);
      if (implementationId) {
        annotate({ selectedApi: implementationId });
        const [versionlessSelectedApi] = splitVersionedKey(implementationId);
        searchParams.versionless_selected_api = versionlessSelectedApi;
      } else {
        const [versionlessAppKey] = splitVersionedKey(appKey);
        searchParams.versionless_selected_api = versionlessAppKey;
      }
    }
    const connectionRefs = input.connections;
    const legacyConnectionIds = input.connectionIds ?? input.authenticationIds;
    if (connectionRefs && connectionRefs.length > 0) {
      const resolvedIds = await Promise.all(connectionRefs.map((ref) => resolveConnectionId({
        connection: ref,
        resolveConnection
      })));
      searchParams.ids = resolvedIds.filter((id) => id != null).join(",");
    } else if (legacyConnectionIds && legacyConnectionIds.length > 0) {
      searchParams.ids = legacyConnectionIds.join(",");
    }
    if (input.search) {
      searchParams.search = input.search;
    } else if (input.title) {
      searchParams.search = input.title;
    }
    const accountId = input.account ?? input.accountId;
    if (accountId) {
      searchParams.account_id = accountId;
    }
    if (input.owner && input.owner !== "me" && !input.includeShared) {
      throw new ZapierValidationError('The "owner" option requires "includeShared" to be true. Without includeShared, only your own connections are returned.');
    }
    const owner = input.includeShared ? input.owner : "me";
    if (owner) {
      searchParams.owner = owner;
    }
    const expiredFilter = input.isExpired ?? input.expired;
    if (input.status !== undefined && expiredFilter !== undefined) {
      throw new ZapierValidationError('The "status" option replaces "expired" and "isExpired", so it cannot be combined with either.');
    }
    const status = input.status ?? (expiredFilter ? "expired" : "active");
    if (status !== "all") {
      searchParams.stale = (status === "expired").toString();
    }
    if (input.cursor) {
      searchParams.offset = input.cursor;
    }
    searchParams.ordering = "personal_first";
    const rawResponse = await api.get("/zapier/api/v4/authentications", {
      searchParams,
      authRequired: true
    });
    const raw = createValidator(RawConnectionsResponseSchema, {
      adaptError: imports.coreOptions?.adaptError
    })(rawResponse);
    let connections = raw.results.map((connection) => normalizeConnectionItem({
      connection,
      adaptError: imports.coreOptions?.adaptError
    }));
    if (input.title) {
      connections = connections.filter((conn) => conn.title === input.title);
    }
    return {
      data: connections.map(transformConnectionItem),
      next: raw.next ?? null
    };
  }
});
var ListClientCredentialsQuerySchema2 = ListClientCredentialsQuerySchema.omit({
  offset: true,
  page_size: true
}).extend({
  pageSize: number2().min(1).optional().describe("Number of credentials per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("List client credentials for the authenticated user");
var ClientCredentialsItemSchema2 = ClientCredentialsItemSchema;
var ClientCredentialsCreatedItemSchema2 = ClientCredentialsCreatedItemSchema;
var clientCredentialsItemFormatter = defineFormatter({
  format: ({ item }) => {
    const details = [];
    if (item.allowed_scopes && item.allowed_scopes.length > 0) {
      details.push({
        text: `Scopes: ${item.allowed_scopes.join(", ")}`,
        style: "accent"
      });
    }
    if (item.created_at) {
      details.push({
        text: `Created: ${new Date(item.created_at).toLocaleDateString()}`,
        style: "dim"
      });
    }
    return { title: item.name, hint: item.client_id, details };
  }
});
var clientCredentialsCreatedItemFormatter = defineFormatter({
  format: ({ item }) => ({
    title: item.name,
    hint: item.client_id,
    details: [
      {
        text: `Client Secret: ${item.client_secret}`,
        style: "accent"
      }
    ]
  })
});
var listClientCredentialsPlugin = defineMethod({
  name: "listClientCredentials",
  imports: [apiPluginRef],
  categories: ["client-credentials"],
  itemType: "ClientCredentials",
  inputSchema: ListClientCredentialsQuerySchema2,
  outputSchema: ClientCredentialsItemSchema2,
  skipOutputValidation: true,
  formatter: clientCredentialsItemFormatter,
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const searchParams = {};
    if (input.pageSize !== undefined) {
      searchParams.page_size = input.pageSize.toString();
    }
    if (input.cursor) {
      searchParams.offset = input.cursor;
    }
    return api.get("/api/v0/client-credentials", {
      searchParams,
      authRequired: true,
      requiredScopes: ["credentials"]
    });
  }
});
var CreateClientCredentialsSchema = CreateClientCredentialsRequestSchema.omit({ allowed_scopes: true }).extend({
  allowedScopes: array(_enum(["credentials", "external"])).default(["external"]).describe("Scopes to allow for these credentials"),
  policy: record(string2(), unknown()).optional().describe("Policy document (JSON) to attach to the credentials").meta({ deprecated: true })
}).describe("Create new client credentials for the authenticated user");
var createClientCredentialsPlugin = defineMethod({
  name: "createClientCredentials",
  imports: [apiPluginRef],
  categories: ["client-credentials"],
  type: "create",
  itemType: "ClientCredentials",
  inputSchema: CreateClientCredentialsSchema,
  outputSchema: ClientCredentialsCreatedItemSchema2,
  skipOutputValidation: true,
  formatter: clientCredentialsCreatedItemFormatter,
  confirm: "create-secret",
  output: "item",
  resolvers: { name: clientCredentialsNameResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const response = await api.post("/api/v0/client-credentials", {
      name: input.name,
      allowed_scopes: input.allowedScopes,
      ...input.policy && { policy: input.policy }
    }, {
      authRequired: true,
      requiredScopes: ["credentials"]
    });
    return { data: response.data };
  }
});
var DeleteClientCredentialsSchema = object({
  clientId: string2().describe("The client ID of the client credentials to delete")
}).describe("Delete client credentials by client ID");
var deleteClientCredentialsPlugin = defineMethod({
  name: "deleteClientCredentials",
  imports: [apiPluginRef],
  categories: ["client-credentials"],
  itemType: "ClientCredentials",
  type: "delete",
  inputSchema: DeleteClientCredentialsSchema,
  output: "raw",
  resolvers: { clientId: clientIdResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    await api.delete(`/api/v0/client-credentials/${input.clientId}`, undefined, {
      authRequired: true,
      requiredScopes: ["credentials"],
      resource: { type: "client-credential", id: input.clientId }
    });
    return { success: true };
  }
});
var GetAppDescription = "Get detailed information about a specific app";
var GetAppSchema = object({
  app: AppPropertySchema
}).describe(GetAppDescription).meta({ aliases: { appKey: "app" } });
var GetAppSchemaDeprecated = object({
  appKey: AppKeyPropertySchema
});
var GetAppInputSchema = union([GetAppSchema, GetAppSchemaDeprecated]).describe(GetAppDescription);
var getAppPlugin = defineMethod({
  name: "getApp",
  imports: [listAppsPlugin],
  categories: ["app"],
  itemType: "App",
  inputSchema: GetAppInputSchema,
  outputSchema: AppItemSchema2,
  skipOutputValidation: true,
  output: "item",
  formatter: appItemFormatter,
  resolvers: { app: appKeyResolver },
  run: async ({ imports, input }) => {
    const appKey = "app" in input ? input.app : input.appKey;
    for await (const app of imports.listApps({ apps: [appKey] }).items()) {
      return { data: app };
    }
    throw new ZapierAppNotFoundError("App not found", { appKey });
  }
});
var GetConnectionDescription = "Get details for a specific connection";
var GetConnectionSchema = object({
  connection: ConnectionPropertySchema
}).describe(GetConnectionDescription).meta({
  aliases: { connectionId: "connection", authenticationId: "connection" }
});
var GetConnectionByConnectionIdSchema = object({
  connectionId: ConnectionIdPropertySchema
});
var GetConnectionByAuthenticationIdSchema = object({
  authenticationId: AuthenticationIdPropertySchema
});
var GetConnectionInputSchema = union([
  GetConnectionSchema,
  GetConnectionByConnectionIdSchema,
  GetConnectionByAuthenticationIdSchema
]).describe(GetConnectionDescription);
var getConnectionPlugin = defineMethod({
  name: "getConnection",
  imports: [apiPluginRef, coreOptionsPluginRef],
  categories: ["connection"],
  itemType: "Connection",
  inputSchema: GetConnectionInputSchema,
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  output: "item",
  formatter: connectionItemFormatter,
  resolvers: { connection: connectionIdGenericResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const resolvedConnectionId = "connection" in input ? input.connection : ("connectionId" in input) ? input.connectionId : input.authenticationId;
    const raw = await api.get(`/zapier/api/v4/authentications/${encodeURIComponent(String(resolvedConnectionId))}/`, {
      resource: {
        type: "connection",
        id: String(resolvedConnectionId)
      }
    });
    return {
      data: transformConnectionItem(normalizeConnectionItem({
        connection: raw,
        adaptError: imports.coreOptions?.adaptError
      }))
    };
  }
});
var FindFirstConnectionSchema = ListConnectionsQuerySchema2.omit({
  connections: true,
  connectionIds: true,
  authenticationIds: true,
  pageSize: true,
  maxItems: true,
  cursor: true
}).describe("Find the first connection matching the criteria");
var findFirstConnectionPlugin = defineMethod({
  name: "findFirstConnection",
  imports: [listConnectionsPlugin],
  categories: ["connection"],
  itemType: "Connection",
  inputSchema: FindFirstConnectionSchema,
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  output: "item",
  formatter: connectionItemFormatter,
  run: async ({ imports, input }) => {
    const connectionsResponse = await imports.listConnections({
      ...input,
      maxItems: 1
    });
    if (connectionsResponse.data.length === 0) {
      throw new ZapierResourceNotFoundError("No connection found matching the specified criteria", { resourceType: "Connection" });
    }
    return { data: connectionsResponse.data[0] };
  }
});
var FindUniqueConnectionSchema = ListConnectionsQuerySchema2.omit({
  connections: true,
  connectionIds: true,
  authenticationIds: true,
  pageSize: true,
  maxItems: true,
  cursor: true
}).describe("Find a unique connection matching the criteria");
var findUniqueConnectionPlugin = defineMethod({
  name: "findUniqueConnection",
  imports: [listConnectionsPlugin],
  categories: ["connection"],
  itemType: "Connection",
  inputSchema: FindUniqueConnectionSchema,
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  output: "item",
  formatter: connectionItemFormatter,
  run: async ({ imports, input }) => {
    const connectionsResponse = await imports.listConnections({
      ...input,
      maxItems: 2
    });
    if (connectionsResponse.data.length === 0) {
      throw new ZapierResourceNotFoundError("No connection found matching the specified criteria", { resourceType: "Connection" });
    }
    if (connectionsResponse.data.length > 1) {
      throw new ZapierValidationError("Multiple connections found matching the specified criteria. Expected exactly one.");
    }
    return { data: connectionsResponse.data[0] };
  }
});
var GetActionRunSchema = object({
  run: string2().min(1).describe("Action run ID returned by `createActionRun`")
}).describe("Fetch the current state of an action run started by `createActionRun`. This is a point-in-time read that returns immediately: a run Zapier has not finished executing comes back with status `waiting`, so call again to check for a result. `runAction` starts a run and waits for its result in one call. Results are stored for seven days after the run was created.");
var ActionRunStatusSchema = openEnum(["waiting", "success", "error", "unknown"], "Where the run is in its lifecycle. `waiting` means Zapier is still executing it; `error` means the app returned a failure (details in `errors`). `unknown` means the response carried no status, so the outcome could not be determined \u2014 treat it as inconclusive rather than as success.");
var ActionRunErrorSchema = object({
  code: string2().optional().describe("Machine-readable error category"),
  title: string2().nullable().optional().describe("Short error label"),
  detail: string2().optional().describe("Human-readable error detail")
});
var ActionRunItemSchema = object({
  id: string2().describe("Action run ID"),
  status: ActionRunStatusSchema,
  results: array(unknown()).describe("Records the action produced. Can be empty even on a successful run."),
  next_page: string2().optional().describe("For bulk read actions, the following page. Pass it back as the `page` for `createActionRun` to fetch that page."),
  errors: array(ActionRunErrorSchema).describe("Errors the app returned while running the action")
});
function toActionRun(runId, payload) {
  if (!payload) {
    return { id: runId, status: "waiting", results: [], errors: [] };
  }
  return {
    id: payload.id ?? runId,
    status: payload.status ?? "unknown",
    results: payload.results ?? [],
    ...payload.next_page != null ? { next_page: String(payload.next_page) } : {},
    errors: payload.errors ?? []
  };
}
var getActionRunPlugin = defineMethod({
  name: "getActionRun",
  imports: [apiPluginRef],
  categories: ["action"],
  itemType: "ActionRun",
  inputSchema: GetActionRunSchema,
  outputSchema: ActionRunItemSchema,
  output: "item",
  run: async ({ imports, input }) => {
    const body = await imports.api.get(actionRunPath(input.run), { resource: { type: "run", id: input.run } });
    return { data: toActionRun(input.run, actionRunPayload(body)) };
  }
});
var RelayRequestSchema = object({
  url: string2().url().describe("The URL to request (will be proxied through Relay)"),
  method: _enum(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]).optional().describe("HTTP method"),
  body: any().optional().describe("Request body as a string"),
  connection: ConnectionPropertySchema.optional(),
  connectionId: ConnectionIdPropertySchema.optional().meta({
    deprecated: true
  }),
  authenticationId: AuthenticationIdPropertySchema.optional().meta({
    deprecated: true
  }),
  callbackUrl: string2().url().optional().describe("URL to send async response to (makes request async)"),
  headers: union([
    record(string2(), string2()),
    _instanceof(Headers),
    array(tuple([string2(), string2()]))
  ]).optional().describe("Request headers")
}).describe("Make authenticated HTTP requests through Zapier's Relay service").meta({
  aliases: { connectionId: "connection", authenticationId: "connection" }
});
var requestPlugin = defineMethod({
  name: "request",
  imports: [fetchPlugin2, coreOptionsPluginRef],
  output: "raw",
  inputSchema: RelayRequestSchema,
  skipInputValidation: true,
  packages: ["cli", "mcp"],
  categories: ["http"],
  deprecation: { message: "Use fetch() instead." },
  returnType: "Response",
  setup: ({ imports }) => {
    const adaptError = imports.coreOptions?.adaptError;
    const validator = createValidator(RelayRequestSchema, { adaptError });
    return { validate: (input) => validator(input) };
  },
  run: async ({ imports, input, state }) => {
    const { validate } = state;
    const {
      url,
      method,
      body,
      headers,
      connection,
      connectionId,
      authenticationId,
      callbackUrl
    } = validate(input);
    return imports.fetch(url, {
      method,
      body,
      headers,
      connection: connection ?? connectionId ?? authenticationId,
      callbackUrl
    });
  }
});
var GetProfileSchema = object({}).optional().describe("Get current user's profile information");
var UserProfileItemSchema = object({
  id: string2(),
  first_name: string2(),
  last_name: string2(),
  full_name: string2(),
  email: string2(),
  email_confirmed: boolean2(),
  timezone: string2()
});
var userProfileItemFormatter = defineFormatter({
  format: ({
    item
  }) => {
    const details = [];
    if (item.email) {
      details.push({ text: item.email, style: "dim" });
    }
    if (item.timezone) {
      details.push({
        text: `Timezone: ${item.timezone}`,
        style: "accent"
      });
    }
    return {
      title: item.full_name,
      hint: item.id,
      details
    };
  }
});
var getProfilePlugin = defineMethod({
  name: "getProfile",
  imports: [apiPluginRef],
  inputSchema: GetProfileSchema,
  output: "item",
  formatter: userProfileItemFormatter,
  categories: ["account"],
  itemType: "Profile",
  outputSchema: UserProfileItemSchema,
  skipOutputValidation: true,
  run: async ({ imports }) => {
    const api = imports.api;
    const profile = await api.get("/zapier/api/v4/profile/", {
      authRequired: true
    });
    return {
      data: {
        id: String(profile.public_id ?? profile.id),
        first_name: profile.first_name,
        last_name: profile.last_name,
        full_name: `${profile.first_name} ${profile.last_name}`,
        email: profile.email,
        email_confirmed: profile.email_confirmed,
        timezone: profile.timezone
      }
    };
  }
});
var STABILITY_DEFINITIONS = {
  stable: "The surface we intend to keep. While the SDK is in Open Beta (0.x), a breaking change can still land in a minor release; we deprecate first where we can, and every one is called out in the changelog with a migration note.",
  beta: "Functionally complete and ready to build against, but the shape may still change as it settles. Changes land in minor releases with a changelog migration note, without a deprecation period.",
  experimental: "Still being designed; may change shape or disappear in any release, without notice."
};
var zapierCoreOptions = {
  adaptError: zapierAdaptError,
  logDeprecation: ({ methodName, deprecation }) => logDeprecation2(`${methodName}() is deprecated. ${deprecation.message}`),
  logStabilityNotice: ({ methodName, stability }) => {
    if (stability === "stable")
      return;
    logStabilityNotice2(`${methodName}() is marked ${stability}. ${STABILITY_DEFINITIONS[stability]}`);
  }
};
var GetConnectionStartUrlSchema = object({
  app: AppPropertySchema
}).describe("Mint a short-lived URL that begins an SDK-initiated connection flow. The URL is signed by zapier.com and bound to the current user/account \u2014 opening it in a different browser session will fail the binding check. Returns the URL as data so the caller decides what to do with it.\n\nUse this directly (rather than the higher-level `create-connection`) when you want either of: (a) hand off the URL and *not* block waiting for completion \u2014 call this alone, skip `wait-for-new-connection` entirely, or (b) do something custom between minting the URL and waiting for the connection \u2014 call this, then email or DM the URL, render it as a QR code for mobile sign-in, etc., then call `wait-for-new-connection`. For the common case where you'd just print and poll back-to-back, `create-connection` is one call.\n\nPair with `wait-for-new-connection` to detect completion: pass the `startedAt` returned here straight through (it's the server's mint time, so polling isn't affected by client clock skew). Example (JS):\n\n```ts\nconst { data: { url, app, startedAt } } = await zapier.getConnectionStartUrl({ app: 'slack' });\n// hand `url` off \u2014 print it, DM it, email it, render a button, whatever\nconst { data: conn } = await zapier.waitForNewConnection({ app, startedAt });\n```");
var GetConnectionStartUrlItemSchema = object({
  url: string2().describe("URL the user should open in their browser to complete the auth flow. Single-use, time-limited."),
  expiresAt: number2().describe("Unix timestamp (seconds) after which the URL's signature is rejected by zapier.com."),
  startedAt: number2().describe("Unix timestamp (seconds) when the server minted the URL. Use it as the `startedAt` for `wait-for-new-connection` so polling is anchored to server time rather than a possibly-skewed client clock."),
  app: string2().describe("Versionless app key the URL was minted for (e.g., 'SlackCLIAPI'). Useful for downstream filtering.")
}).describe("The signed start-URL plus metadata needed to poll for completion.");
var START_PATH = "/zapier/api/authentications/v1/sdk/connections/start";
var getConnectionStartUrlPlugin = defineMethod({
  name: "getConnectionStartUrl",
  imports: [manifestPluginRef, apiPluginRef],
  categories: ["connection"],
  type: "create",
  itemType: "ConnectionStartUrl",
  inputSchema: GetConnectionStartUrlSchema,
  outputSchema: GetConnectionStartUrlItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { app: appKeyResolver },
  run: async ({ imports, input, annotate }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const versionedKey = await getVersionedImplementationId(input.app);
    const selectedApi = versionedKey ? versionedKey.split("@")[0] : input.app;
    annotate({ selectedApi });
    const response = await api.post(START_PATH, { selected_api: selectedApi }, { authRequired: true });
    return {
      data: GetConnectionStartUrlItemSchema.parse({
        url: response.url,
        expiresAt: response.expires_at,
        startedAt: response.started_at,
        app: selectedApi
      })
    };
  }
});
var WaitForNewConnectionSchema = object({
  app: AppPropertySchema,
  startedAt: number2().int().nonnegative().describe("Unix timestamp (seconds). Only connections whose `date` is at or after this value count as 'new'. Prefer the `startedAt` returned by `get-connection-start-url` \u2014 it's server-stamped, so the comparison isn't thrown off by client clock skew. If you mint the timestamp yourself, capture it *before* showing the start URL so a fast OAuth completion isn't missed."),
  timeoutSeconds: number2().int().positive().optional().describe("How long to wait before giving up. Default 5 minutes (300)."),
  timeoutMs: number2().int().positive().optional().describe("How long to wait before giving up. Default 5 minutes (300_000).").meta({ deprecated: true }),
  pollIntervalMilliseconds: number2().int().positive().optional().describe("Delay before the first poll request, in ms. Default 3 seconds (3_000). Subsequent polling cadence is managed by the SDK's polling primitive (backoff with sane defaults)."),
  pollIntervalMs: number2().int().positive().optional().describe("Delay before the first poll request, in ms. Default 3 seconds (3_000). Subsequent polling cadence is managed by the SDK's polling primitive (backoff with sane defaults).").meta({ deprecated: true })
}).describe("Wait for a new connection to appear for the given app. Polls the connections list newest-first until the most recent matching row's `date` is at or after the started-at timestamp, then returns it. Pair with `get-connection-start-url` \u2014 that mints the URL the user opens, this waits for the resulting connection to land. Errors with a timeout after the configured timeout (default 5 min). Example (JS):\n\n```ts\nconst { data: { url, app, startedAt } } = await zapier.getConnectionStartUrl({ app: 'slack' });\n// show `url` to the user via the channel they're reading from\nconst { data: conn } = await zapier.waitForNewConnection({ app, startedAt });\n```");
var WaitForNewConnectionItemSchema = object({
  id: string2().describe("The new connection's ID. Public UUID when available, falling back to the numeric ID."),
  app: string2().describe("Versionless app key the connection was created for (e.g., 'SlackCLIAPI')."),
  title: string2().nullable().optional().describe("Human-readable connection title set by the auth flow, when available.")
}).describe("The new connection that was detected.");
var WaitForNewConnectionRowSchema = object({
  id: union([string2(), number2()]),
  public_id: string2().optional(),
  date: string2().optional(),
  title: string2().nullable().optional(),
  label: string2().nullable().optional()
});
var WaitForNewConnectionResponseSchema = object({
  results: array(WaitForNewConnectionRowSchema)
});
var CONNECTIONS_PATH = "/zapier/api/v4/authentications";
var waitForNewConnectionPlugin = defineMethod({
  name: "waitForNewConnection",
  imports: [manifestPluginRef, apiPluginRef, coreOptionsPluginRef],
  categories: ["connection"],
  itemType: "Connection",
  inputSchema: WaitForNewConnectionSchema,
  outputSchema: WaitForNewConnectionItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { app: appKeyResolver },
  run: async ({ imports, input, annotate }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const validateConnectionsResponse = createValidator(WaitForNewConnectionResponseSchema, { adaptError: imports.coreOptions?.adaptError });
    const versionedKey = await getVersionedImplementationId(input.app);
    const [appKey] = splitVersionedKey(versionedKey ?? input.app);
    annotate({ selectedApi: appKey });
    try {
      const top = await api.poll(CONNECTIONS_PATH, {
        searchParams: {
          versionless_selected_api: appKey,
          owner: "me",
          stale: "false",
          ordering: "-date",
          limit: "1"
        },
        authRequired: true,
        timeoutMilliseconds: input.timeoutSeconds != null ? input.timeoutSeconds * 1000 : input.timeoutMs ?? 300000,
        initialDelayMilliseconds: input.pollIntervalMilliseconds ?? input.pollIntervalMs ?? 3000,
        isPending: (body) => {
          const rows = validateConnectionsResponse(body).results;
          const head = rows[0];
          if (!head?.date)
            return true;
          const created = Math.floor(new Date(head.date).getTime() / 1000);
          return !Number.isFinite(created) || created < input.startedAt;
        },
        resultExtractor: (body) => validateConnectionsResponse(body).results[0]
      });
      return {
        data: WaitForNewConnectionItemSchema.parse({
          id: String(top.public_id ?? top.id),
          app: appKey,
          title: top.title || top.label || null
        })
      };
    } catch (err) {
      if (isZapierTimeoutError(err)) {
        throw new ZapierTimeoutError(`Timed out waiting for a new "${appKey}" connection. If the user completed the auth flow, retrieve the connection via sdk.getConnection({ connection: id }) with the ID shown on the completion page.`);
      }
      throw err;
    }
  }
});
function shouldOpenBrowser() {
  if (isCiEnv())
    return false;
  const env = globalThis.process?.env;
  if (env?.SSH_TTY || env?.SSH_CONNECTION)
    return false;
  if (globalThis.process?.platform === "linux" && !env?.DISPLAY && !env?.WAYLAND_DISPLAY) {
    return false;
  }
  return true;
}
function isCiEnv() {
  const env = globalThis.process?.env;
  return !!(env?.CI || env?.CONTINUOUS_INTEGRATION || env?.GITHUB_ACTIONS || env?.JENKINS_URL || env?.GITLAB_CI || env?.CIRCLECI || env?.TRAVIS || env?.BUILDKITE || env?.DRONE || env?.BITBUCKET_PIPELINES_UUID);
}
var CreateConnectionSchema = object({
  app: AppPropertySchema,
  browser: _enum(["auto", "always", "never"]).default("auto").describe("When to auto-open the URL in a browser. `auto` (default) opens in local sessions and skips opening in CI / SSH / headless-Linux. `always` forces the open attempt. `never` skips it. The URL is always printed to stderr regardless \u2014 a failed or skipped open degrades gracefully to copy-paste."),
  timeoutSeconds: number2().int().positive().optional().describe("How long to wait for the user to complete the connection flow before giving up. Default 5 minutes (300)."),
  timeoutMs: number2().int().positive().optional().describe("How long to wait for the user to complete the connection flow before giving up. Default 5 minutes (300_000).").meta({ deprecated: true }),
  pollIntervalMilliseconds: number2().int().positive().optional().describe("Delay before the first poll request, in ms. Default 3 seconds (3_000). Subsequent polling cadence is managed by the SDK's polling primitive (backoff with sane defaults)."),
  pollIntervalMs: number2().int().positive().optional().describe("Delay before the first poll request, in ms. Default 3 seconds (3_000). Subsequent polling cadence is managed by the SDK's polling primitive (backoff with sane defaults).").meta({ deprecated: true })
}).describe("Create a new app connection, end-to-end. Mints the start URL via `get-connection-start-url`, prints it to stderr, opportunistically opens it in a browser when it looks safe to do so (skipping CI / SSH / headless-Linux by default \u2014 pass `--browser always` to force, `--browser never` to suppress), then polls via `wait-for-new-connection` until the user completes OAuth and the new connection appears. Returns the connection.\n\nThis is the right command for most callers. Reach for the lower-level building blocks when you want either of: (a) hand off the URL and *not* block on completion \u2014 call `get-connection-start-url` alone, no `wait-for-new-connection` needed, or (b) do something custom between minting the URL and waiting \u2014 call `get-connection-start-url`, do your work (email or DM the URL, render a QR code, etc.), then `wait-for-new-connection`.");
var CreateConnectionItemSchema = object({
  id: string2().describe("The new connection's ID. Public UUID when available, falling back to the numeric ID."),
  app: string2().describe("Versionless app key the connection was created for (e.g., 'SlackCLIAPI')."),
  title: string2().nullable().optional().describe("Human-readable connection title set by the auth flow, when available.")
}).describe("The newly created connection.");
var createConnectionPlugin = defineMethod({
  name: "createConnection",
  imports: [getConnectionStartUrlPlugin, waitForNewConnectionPlugin],
  categories: ["connection"],
  type: "create",
  itemType: "Connection",
  inputSchema: CreateConnectionSchema,
  outputSchema: CreateConnectionItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { app: appKeyResolver },
  formatter: defineFormatter({
    format: ({ item }) => ({
      title: `Connection created: ${item.title || item.id}`,
      hint: item.id,
      details: [
        { text: `App: ${item.app}`, style: "normal" },
        { text: `ID:  ${item.id}`, style: "accent" }
      ]
    })
  }),
  run: async ({ imports, input, annotate }) => {
    const { data: start } = await imports.getConnectionStartUrl({
      app: input.app
    });
    annotate({ selectedApi: start.app });
    console.error(`
Open this URL to complete the connection:
  ${start.url}
`);
    const shouldOpen = input.browser === "always" || input.browser === "auto" && shouldOpenBrowser();
    if (shouldOpen) {
      try {
        await open_url_default(start.url);
      } catch {}
    }
    const { data: fresh } = await imports.waitForNewConnection({
      app: start.app,
      startedAt: start.startedAt,
      timeoutSeconds: input.timeoutSeconds,
      timeoutMs: input.timeoutMs,
      pollIntervalMilliseconds: input.pollIntervalMilliseconds ?? input.pollIntervalMs
    });
    return {
      data: CreateConnectionItemSchema.parse({
        id: fresh.id,
        app: start.app,
        title: fresh.title ?? null
      })
    };
  }
});
var listAuthenticationsPlugin = defineMethod({
  name: "listAuthentications",
  imports: [listConnectionsPlugin],
  output: { type: "list", adaptPage: toSdkPageInput },
  inputSchema: ListConnectionsQuerySchema2,
  packages: ["cli", "mcp"],
  categories: ["connection"],
  deprecation: { message: "Use listConnections instead." },
  itemType: "Connection",
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  formatter: connectionItemFormatter,
  run: async ({ imports, input }) => {
    return await imports.listConnections(input);
  }
});
var getAuthenticationPlugin = defineMethod({
  name: "getAuthentication",
  imports: [getConnectionPlugin],
  output: "raw",
  inputSchema: GetConnectionInputSchema,
  skipInputValidation: true,
  packages: ["cli", "mcp"],
  categories: ["connection"],
  deprecation: { message: "Use getConnection instead." },
  type: "item",
  itemType: "Connection",
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  formatter: connectionItemFormatter,
  run: ({ imports, input }) => {
    return imports.getConnection(input);
  }
});
var findFirstAuthenticationPlugin = defineMethod({
  name: "findFirstAuthentication",
  imports: [findFirstConnectionPlugin],
  output: "raw",
  inputSchema: FindFirstConnectionSchema,
  skipInputValidation: true,
  packages: ["cli", "mcp"],
  categories: ["connection"],
  deprecation: { message: "Use findFirstConnection instead." },
  type: "item",
  itemType: "Connection",
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  formatter: connectionItemFormatter,
  run: ({ imports, input }) => {
    return imports.findFirstConnection(input);
  }
});
var findUniqueAuthenticationPlugin = defineMethod({
  name: "findUniqueAuthentication",
  imports: [findUniqueConnectionPlugin],
  output: "raw",
  inputSchema: FindUniqueConnectionSchema,
  skipInputValidation: true,
  packages: ["cli", "mcp"],
  categories: ["connection"],
  deprecation: { message: "Use findUniqueConnection instead." },
  type: "item",
  itemType: "Connection",
  outputSchema: ConnectionItemSchema2,
  skipOutputValidation: true,
  formatter: connectionItemFormatter,
  run: ({ imports, input }) => {
    return imports.findUniqueConnection(input);
  }
});
var listInputFieldsDeprecatedPlugin = defineMethod({
  name: "listInputFields",
  imports: [listActionInputFieldsPlugin],
  output: {
    type: "list",
    adaptPage: toSdkPageInput,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  inputSchema: ListActionInputFieldsInputSchema,
  categories: ["action"],
  deprecation: { message: "Use listActionInputFields instead." },
  itemType: "RootField",
  outputSchema: RootFieldItemSchema,
  skipOutputValidation: true,
  formatter: rootFieldItemFormatter,
  run: async ({ imports, input }) => {
    return await imports.listActionInputFields(input);
  }
});
var listInputFieldChoicesDeprecatedPlugin = defineMethod({
  name: "listInputFieldChoices",
  imports: [listActionInputFieldChoicesPlugin],
  output: {
    type: "list",
    adaptPage: toSdkPageInput,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  inputSchema: ListActionInputFieldChoicesInputSchema,
  categories: ["action"],
  deprecation: { message: "Use listActionInputFieldChoices instead." },
  itemType: "InputFieldChoiceItem",
  outputSchema: InputFieldChoiceItemSchema,
  skipOutputValidation: true,
  formatter: inputFieldChoiceItemFormatter,
  run: async ({ imports, input }) => {
    return await imports.listActionInputFieldChoices(input);
  }
});
var getInputFieldsSchemaDeprecatedPlugin = defineMethod({
  name: "getInputFieldsSchema",
  imports: [getActionInputFieldsSchemaPlugin],
  output: "raw",
  inputSchema: GetActionInputFieldsSchemaInputSchema,
  skipInputValidation: true,
  categories: ["action"],
  deprecation: { message: "Use getActionInputFieldsSchema instead." },
  type: "function",
  run: ({ imports, input }) => {
    return imports.getActionInputFieldsSchema(input);
  }
});
var TriggerInboxStatusSchema = union([
  _enum([
    "initializing",
    "active",
    "paused",
    "deleting",
    "initialization_failure"
  ]),
  string2()
]).describe("Inbox lifecycle status");
var TriggerInboxPausedReasonSchema = union([
  _enum([
    "user",
    "authentication",
    "authentication_access_revoked",
    "partner_revoked",
    "subscribe_failed",
    "migrate_failed",
    "abandoned",
    "unknown",
    "upstream_failures"
  ]),
  string2()
]).describe("Why the inbox was paused, if applicable");
var TriggerSubscriptionApiSchema = object({
  connection_id: union([string2(), number2(), _null3()]),
  app_key: string2(),
  action_key: string2(),
  inputs: record(string2(), unknown())
});
var TriggerInboxItemSchema = object({
  id: string2(),
  created_at: string2(),
  key: string2().nullable(),
  name: string2().nullable(),
  status: TriggerInboxStatusSchema,
  paused_reason: TriggerInboxPausedReasonSchema.nullable(),
  notification_url: string2().nullable(),
  subscription: TriggerSubscriptionApiSchema
});
var CreateTriggerInboxDescription = "Create a new trigger inbox subscription. Always creates a new inbox; use ensureTriggerInbox for get-or-create on a stable key.";
var CreateTriggerInboxSchema = object({
  key: TriggerInboxKeyPropertySchema.optional().describe("Optional inbox key. Auto-generated when omitted. Throws a conflict error if the key is already in use by another subscription."),
  name: TriggerInboxNamePropertySchema.optional().describe("Optional inbox name. Auto-generated when omitted. Throws a conflict error if the name is already in use by another subscription.").meta({ deprecated: true }),
  app: AppPropertySchema,
  action: ActionPropertySchema,
  connection: ConnectionPropertySchema.nullable().optional().describe("Connection alias or connection ID. Optional for triggers that don't require auth."),
  inputs: InputsPropertySchema.optional().describe("Input parameters for the trigger subscription"),
  notificationUrl: string2().url().optional().describe("Webhook URL to POST to when new messages arrive")
}).describe(CreateTriggerInboxDescription);
var triggerInboxItemFormatter = defineFormatter({
  format: ({ item }) => {
    const details = [
      {
        text: `Status: ${item.status}`,
        style: item.status === "active" ? "accent" : "dim"
      },
      {
        text: `Subscription: ${item.subscription.app_key} / ${item.subscription.action_key}`,
        style: "dim"
      }
    ];
    if (item.paused_reason) {
      details.push({
        text: `Paused reason: ${item.paused_reason}`,
        style: "warning"
      });
    }
    if (item.notification_url) {
      details.push({
        text: `Notify: ${item.notification_url}`,
        style: "dim"
      });
    }
    return {
      title: item.key ?? item.name ?? `Trigger Inbox ${item.id}`,
      hint: item.id,
      details
    };
  }
});
var triggerCategories = ["trigger"];
function deriveReadOperation() {
  const annotations = { operationType: "read" };
  return { ...annotations };
}
var UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function resolveTriggerInboxId({
  api,
  inbox
}) {
  if (UUID_REGEX.test(inbox)) {
    return inbox;
  }
  const rawResponse = await api.get("/trigger-inbox/api/v1/inboxes", {
    searchParams: { key: inbox, limit: "1" },
    authRequired: true
  });
  const response = rawResponse;
  const id = response.results?.[0]?.id;
  if (!id) {
    throw new ZapierResourceNotFoundError(`No trigger inbox with key "${inbox}" found.`, { resourceType: "trigger_inbox", resourceId: inbox });
  }
  return id;
}
function extractErrorDetail(data) {
  if (typeof data !== "object" || data === null)
    return;
  const errors = data.errors;
  if (!Array.isArray(errors) || errors.length === 0)
    return;
  const first = errors[0];
  if (typeof first !== "object" || first === null)
    return;
  const detail = first.detail;
  return typeof detail === "string" ? detail : undefined;
}
var createTriggerInboxPlugin = defineMethod({
  name: "createTriggerInbox",
  imports: [connectionsPluginRef, manifestPluginRef, apiPluginRef],
  categories: triggerCategories,
  type: "create",
  itemType: "TriggerInbox",
  inputSchema: CreateTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  annotator: deriveReadOperation,
  resolvers: {
    key: defineResolver({ type: "static", inputType: "text" }),
    app: appKeyResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsResolver,
    actionType: defineResolver({ type: "constant", value: "read" })
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const resolveConnection = imports.connections.resolveConnection;
    const {
      app: appKey,
      action: actionKey,
      connection,
      inputs = {},
      notificationUrl
    } = input;
    const key = input.key ?? input.name;
    const resolvedConnectionId = await resolveConnectionId({
      connection,
      resolveConnection
    });
    const selectedApi = await getVersionedImplementationId(appKey);
    if (!selectedApi) {
      throw new ZapierConfigurationError(`No current_implementation_id found for app "${appKey}"`, { configType: "current_implementation_id" });
    }
    const requestBody = {
      subscription: {
        app_key: selectedApi,
        action_key: actionKey,
        inputs,
        connection_id: resolvedConnectionId ?? null
      }
    };
    if (key !== undefined) {
      requestBody.key = key;
    }
    if (notificationUrl !== undefined) {
      requestBody.notification_url = notificationUrl;
    }
    const rawResponse = await api.post("/trigger-inbox/api/v1/inboxes", requestBody, {
      authRequired: true,
      customErrorHandler: ({ status, data }) => {
        if (status === 409) {
          const detail = extractErrorDetail(data);
          return new ZapierConflictError(detail ?? `An inbox with key "${key}" already exists with a different subscription.`, { statusCode: status, resourceType: "trigger_inbox" });
        }
        return;
      }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var EnsureTriggerInboxDescription = "Get-or-create a trigger inbox by key. Idempotent on (user, account, key): returns the existing inbox if a matching subscription is registered, creates a new one otherwise. Throws ZapierConflictError if the key exists with a different subscription.";
var EnsureTriggerInboxBaseSchema = object({
  app: AppPropertySchema,
  action: ActionPropertySchema,
  connection: ConnectionPropertySchema.nullable().optional().describe("Connection alias or connection ID. Optional for triggers that don't require auth."),
  inputs: InputsPropertySchema.optional().describe("Input parameters for the trigger subscription"),
  notificationUrl: string2().url().optional().describe("Webhook URL to POST to when new messages arrive")
});
var EnsureTriggerInboxSchema = object({
  key: TriggerInboxKeyPropertySchema.describe("Inbox key; serves as the idempotency key. Required for ensureTriggerInbox \u2014 without one, the API mints a fresh inbox each call (use createTriggerInbox for that path).")
}).merge(EnsureTriggerInboxBaseSchema).describe(EnsureTriggerInboxDescription).meta({ aliases: { name: "key" } });
var EnsureTriggerInboxSchemaDeprecated = object({
  name: TriggerInboxNamePropertySchema.describe("Inbox name; serves as the idempotency key. Required for ensureTriggerInbox \u2014 without one, the API mints a fresh inbox each call (use createTriggerInbox for that path).")
}).merge(EnsureTriggerInboxBaseSchema);
var EnsureTriggerInboxInputSchema = union([EnsureTriggerInboxSchema, EnsureTriggerInboxSchemaDeprecated]).describe(EnsureTriggerInboxDescription);
var ensureTriggerInboxPlugin = defineMethod({
  name: "ensureTriggerInbox",
  imports: [connectionsPluginRef, manifestPluginRef, apiPluginRef],
  categories: triggerCategories,
  type: "create",
  itemType: "TriggerInbox",
  inputSchema: EnsureTriggerInboxInputSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  annotator: deriveReadOperation,
  resolvers: {
    key: defineResolver({ type: "static", inputType: "text" }),
    app: appKeyResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsResolver,
    actionType: defineResolver({ type: "constant", value: "read" })
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const getVersionedImplementationId = imports.manifest.getVersionedImplementationId;
    const resolveConnection = imports.connections.resolveConnection;
    const {
      app: appKey,
      action: actionKey,
      connection,
      inputs = {},
      notificationUrl
    } = input;
    const key = "key" in input ? input.key : input.name;
    const resolvedConnectionId = await resolveConnectionId({
      connection,
      resolveConnection
    });
    const selectedApi = await getVersionedImplementationId(appKey);
    if (!selectedApi) {
      throw new ZapierConfigurationError(`No current_implementation_id found for app "${appKey}"`, { configType: "current_implementation_id" });
    }
    const requestBody = {
      key,
      subscription: {
        app_key: selectedApi,
        action_key: actionKey,
        inputs,
        connection_id: resolvedConnectionId ?? null
      }
    };
    if (notificationUrl !== undefined) {
      requestBody.notification_url = notificationUrl;
    }
    const rawResponse = await api.put("/trigger-inbox/api/v1/inboxes", requestBody, {
      authRequired: true,
      customErrorHandler: ({ status, data }) => {
        if (status === 409) {
          const detail = extractErrorDetail(data);
          return new ZapierConflictError(detail ?? `An inbox with key "${key}" already exists with a different subscription.`, { statusCode: status, resourceType: "trigger_inbox" });
        }
        return;
      }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var ListTriggerInboxesSchema = object({
  key: string2().min(1).optional().describe("Filter by inbox key (exact match). Keys are unique per (user, account), so this returns at most one inbox."),
  name: string2().min(1).optional().describe("Filter by inbox name (exact match). Names are unique per (user, account), so this returns at most one inbox.").meta({ deprecated: true }),
  status: TriggerInboxStatusSchema.optional().describe("Filter by inbox status"),
  pageSize: number2().int().min(1).optional().describe("Number of inboxes per page"),
  maxItems: number2().int().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor (offset) to start from for pagination")
}).describe("List all trigger inboxes for the authenticated user");
var ListTriggerInboxesApiResponseSchema = object({
  count: number2().int(),
  next: string2().nullable().optional(),
  previous: string2().nullable().optional(),
  results: array(TriggerInboxItemSchema)
});
var listTriggerInboxesPlugin = defineMethod({
  name: "listTriggerInboxes",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "list",
  itemType: "TriggerInbox",
  inputSchema: ListTriggerInboxesSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  formatter: triggerInboxItemFormatter,
  run: async ({ imports, input }) => {
    const api = imports.api;
    const searchParams = {};
    if (input.pageSize !== undefined) {
      searchParams.limit = input.pageSize.toString();
    }
    if (input.cursor) {
      searchParams.offset = input.cursor;
    }
    if (input.status) {
      searchParams.status = input.status;
    }
    const keyFilter = input.key ?? input.name;
    if (keyFilter) {
      searchParams.key = keyFilter;
    }
    const rawResponse = await api.get("/trigger-inbox/api/v1/inboxes", {
      searchParams,
      authRequired: true
    });
    const response = ListTriggerInboxesApiResponseSchema.parse(rawResponse);
    return {
      data: response.results,
      next: response.next ?? null
    };
  }
});
var GetTriggerInboxSchema = object({
  inbox: TriggerInboxPropertySchema
}).describe("Get details of a trigger inbox by ID");
var getTriggerInboxPlugin = defineMethod({
  name: "getTriggerInbox",
  imports: [apiPluginRef],
  categories: triggerCategories,
  itemType: "TriggerInbox",
  inputSchema: GetTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const rawResponse = await api.get(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}`, {
      authRequired: true,
      resource: { type: "trigger_inbox", id: inboxId }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var UpdateTriggerInboxSchema = object({
  inbox: TriggerInboxPropertySchema,
  notificationUrl: string2().url().nullable().optional().describe("Webhook URL to POST to when new messages arrive. Pass null to clear.")
}).describe("Update settings on an existing trigger inbox");
var updateTriggerInboxPlugin = defineMethod({
  name: "updateTriggerInbox",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "update",
  itemType: "TriggerInbox",
  inputSchema: UpdateTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox, notificationUrl } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const requestBody = {};
    if (notificationUrl !== undefined) {
      requestBody.notification_url = notificationUrl;
    }
    const rawResponse = await api.patch(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}`, requestBody, {
      authRequired: true,
      resource: { type: "trigger_inbox", id: inboxId }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var DeleteTriggerInboxSchema = object({
  inbox: TriggerInboxPropertySchema
}).describe("Mark a trigger inbox for deletion");
var deleteTriggerInboxPlugin = defineMethod({
  name: "deleteTriggerInbox",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "delete",
  itemType: "TriggerInbox",
  inputSchema: DeleteTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "raw",
  formatter: triggerInboxItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  confirm: "delete",
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const rawResponse = await api.delete(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}`, undefined, {
      authRequired: true,
      resource: { type: "trigger_inbox", id: inboxId }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var PauseTriggerInboxSchema = object({
  inbox: TriggerInboxPropertySchema
}).describe("Pause a trigger inbox; events stop being collected");
var pauseTriggerInboxPlugin = defineMethod({
  name: "pauseTriggerInbox",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "update",
  itemType: "TriggerInbox",
  inputSchema: PauseTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const rawResponse = await api.post(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/pause`, undefined, {
      authRequired: true,
      resource: { type: "trigger_inbox", id: inboxId }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var ResumeTriggerInboxSchema = object({
  inbox: TriggerInboxPropertySchema
}).describe("Resume a paused trigger inbox; events resume being collected");
var resumeTriggerInboxPlugin = defineMethod({
  name: "resumeTriggerInbox",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "update",
  itemType: "TriggerInbox",
  inputSchema: ResumeTriggerInboxSchema,
  outputSchema: TriggerInboxItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: triggerInboxItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const rawResponse = await api.post(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/resume`, undefined, {
      authRequired: true,
      resource: { type: "trigger_inbox", id: inboxId }
    });
    return { data: TriggerInboxItemSchema.parse(rawResponse) };
  }
});
var TriggerMessageStatusSchema = union([_enum(["available", "leased", "acked", "quarantined"]), string2()]).describe("Message lifecycle status");
var TriggerMessageAttributesSchema = object({
  lease_count: number2().int(),
  error_message: string2().nullable(),
  possible_duplicate_data: boolean2()
});
var TriggerMessageItemSchema = object({
  id: string2(),
  created_at: string2(),
  status: TriggerMessageStatusSchema,
  message_attributes: TriggerMessageAttributesSchema
});
var LeasedTriggerMessageItemSchema = TriggerMessageItemSchema.extend({
  payload: record(string2(), unknown())
});
var ListTriggerInboxMessagesSchema = object({
  inbox: TriggerInboxPropertySchema,
  pageSize: number2().int().min(1).optional().describe("Number of messages per page"),
  maxItems: number2().int().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Pagination cursor")
}).describe("List messages in a trigger inbox (no payload, status-only)");
var ListTriggerInboxMessagesApiResponseSchema = object({
  next: string2().nullable().optional(),
  previous: string2().nullable().optional(),
  results: array(TriggerMessageItemSchema)
});
function buildBaseDetails(item) {
  const details = [
    { text: `Status: ${item.status}`, style: "dim" },
    {
      text: `Lease count: ${item.message_attributes.lease_count}`,
      style: "dim"
    }
  ];
  if (item.message_attributes.error_message) {
    details.push({
      text: `Error: ${item.message_attributes.error_message}`,
      style: "warning"
    });
  }
  if (item.message_attributes.possible_duplicate_data) {
    details.push({ text: "Possible duplicate data", style: "warning" });
  }
  return details;
}
var triggerMessageItemFormatter = defineFormatter({
  format: ({ item }) => ({
    title: `Message ${item.id}`,
    hint: item.id,
    details: buildBaseDetails(item)
  })
});
defineFormatter({
  format: ({ item }) => ({
    title: `Message ${item.id}`,
    hint: item.id,
    raw: item.payload,
    details: buildBaseDetails(item)
  })
});
var listTriggerInboxMessagesPlugin = defineMethod({
  name: "listTriggerInboxMessages",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "list",
  itemType: "TriggerMessage",
  inputSchema: ListTriggerInboxMessagesSchema,
  outputSchema: TriggerMessageItemSchema,
  skipOutputValidation: true,
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  formatter: triggerMessageItemFormatter,
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox, cursor, pageSize } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const searchParams = {};
    if (pageSize !== undefined) {
      searchParams.limit = pageSize.toString();
    }
    if (cursor) {
      searchParams.cursor = cursor;
    }
    const rawResponse = await api.get(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/messages`, { searchParams, authRequired: true });
    const response = ListTriggerInboxMessagesApiResponseSchema.parse(rawResponse);
    return {
      data: response.results,
      next: response.next ?? null
    };
  }
});
var LeaseTriggerInboxMessagesSchema = object({
  inbox: TriggerInboxPropertySchema,
  leaseLimit: LeaseLimitPropertySchema.optional(),
  leaseSeconds: LeaseSecondsPropertySchema.optional(),
  signal: custom((v) => v instanceof AbortSignal).optional().describe("Abort signal forwarded to the lease HTTP request. Aborting causes the in-flight request to reject with AbortError.")
}).describe("Lease up to N messages from a trigger inbox. Returns messages plus a lease ID; ack within the lease window to remove from the inbox.");
var InboxAttributesSchema = object({
  status: TriggerInboxStatusSchema,
  paused_reason: TriggerInboxPausedReasonSchema.nullable()
});
var LeaseTriggerInboxMessagesItemSchema = object({
  lease_id: string2().nullable(),
  leased_until: string2().nullable(),
  results: array(LeasedTriggerMessageItemSchema),
  inbox_attributes: InboxAttributesSchema
});
function parseLeaseConflict(data) {
  if (typeof data !== "object" || data === null)
    return {};
  const detail = data.detail;
  const inboxAttributes = data.inbox_attributes;
  let pausedReason;
  if (typeof inboxAttributes === "object" && inboxAttributes !== null) {
    const pr = inboxAttributes.paused_reason;
    if (typeof pr === "string" && pr.length > 0)
      pausedReason = pr;
  }
  return {
    detail: typeof detail === "string" ? detail : undefined,
    pausedReason
  };
}
var leaseTriggerInboxMessagesPlugin = defineMethod({
  name: "leaseTriggerInboxMessages",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "create",
  itemType: "TriggerInboxLease",
  inputSchema: LeaseTriggerInboxMessagesSchema,
  outputSchema: LeaseTriggerInboxMessagesItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: {
    inbox: triggerInboxResolver,
    leaseLimit: defineResolver({ type: "static", inputType: "text" }),
    leaseSeconds: defineResolver({ type: "static", inputType: "text" })
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox, leaseLimit, leaseSeconds, signal } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const requestBody = {};
    if (leaseLimit !== undefined) {
      requestBody.lease_limit = leaseLimit;
    }
    if (leaseSeconds !== undefined) {
      requestBody.lease_seconds = leaseSeconds;
    }
    const rawResponse = await api.post(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/messages/lease`, requestBody, {
      authRequired: true,
      signal,
      customErrorHandler: ({ status, data }) => {
        if (status !== 409)
          return;
        const { detail, pausedReason } = parseLeaseConflict(data);
        const baseMessage = detail ?? "Inbox is paused and fully drained";
        const message = pausedReason ? `${baseMessage} (paused_reason: ${pausedReason})` : baseMessage;
        return new ZapierConflictError(message, {
          statusCode: status,
          resourceType: "trigger_inbox"
        });
      }
    });
    return { data: LeaseTriggerInboxMessagesItemSchema.parse(rawResponse) };
  }
});
var AckTriggerInboxMessagesSchema = object({
  inbox: TriggerInboxPropertySchema,
  lease: LeasePropertySchema,
  messages: array(string2().min(1)).optional().describe("Specific message IDs to ack. Omit to ack every message in the lease.")
}).describe("Acknowledge messages from a lease. Acked messages are removed from the inbox; unacked ones return to the available pool when the lease expires.");
var AckTriggerInboxMessagesItemSchema = object({
  acked_id: string2().nullable(),
  results: array(TriggerMessageItemSchema)
});
var ackTriggerInboxMessagesPlugin = defineMethod({
  name: "ackTriggerInboxMessages",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "create",
  itemType: "TriggerInboxAck",
  inputSchema: AckTriggerInboxMessagesSchema,
  outputSchema: AckTriggerInboxMessagesItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: {
    inbox: triggerInboxResolver,
    lease: defineResolver({ type: "static", inputType: "text" }),
    messages: triggerMessagesResolver
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox, lease, messages } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const requestBody = {
      lease_id: lease
    };
    if (messages !== undefined) {
      requestBody.message_ids = messages;
    }
    const rawResponse = await api.post(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/messages/ack`, requestBody, { authRequired: true });
    return { data: AckTriggerInboxMessagesItemSchema.parse(rawResponse) };
  }
});
var ReleaseTriggerInboxMessagesSchema = object({
  inbox: TriggerInboxPropertySchema,
  lease: LeasePropertySchema,
  messages: array(string2().min(1)).optional().describe("Specific message IDs to release. Omit to release every message in the lease.")
}).describe("Release messages from a lease back to the inbox without acknowledging them. Released messages become immediately available for re-leasing. The lease attempt still counts against the per-message lease limit; releasing does not refund the attempt.");
var ReleaseTriggerInboxMessagesItemSchema = object({
  released_id: string2().nullable(),
  results: array(TriggerMessageItemSchema)
});
var releaseTriggerInboxMessagesPlugin = defineMethod({
  name: "releaseTriggerInboxMessages",
  imports: [apiPluginRef],
  categories: triggerCategories,
  type: "create",
  itemType: "TriggerInboxRelease",
  inputSchema: ReleaseTriggerInboxMessagesSchema,
  outputSchema: ReleaseTriggerInboxMessagesItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: {
    inbox: triggerInboxResolver,
    lease: defineResolver({ type: "static", inputType: "text" }),
    messages: triggerMessagesResolver
  },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const { inbox, lease, messages } = input;
    const inboxId = await resolveTriggerInboxId({ api, inbox });
    const requestBody = {
      lease_id: lease
    };
    if (messages !== undefined) {
      requestBody.message_ids = messages;
    }
    const rawResponse = await api.post(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/messages/release`, requestBody, { authRequired: true });
    return { data: ReleaseTriggerInboxMessagesItemSchema.parse(rawResponse) };
  }
});
function createBatchTracker() {
  const batches = /* @__PURE__ */ new Map;
  return {
    addBatch(id, total) {
      batches.set(id, { total, inFlight: 0, completed: 0 });
    },
    markInFlight(id) {
      const e = batches.get(id);
      if (e)
        e.inFlight++;
    },
    markCompleted(id) {
      const e = batches.get(id);
      if (!e)
        return;
      e.inFlight--;
      e.completed++;
    },
    finalizeIfDone(id) {
      const e = batches.get(id);
      if (e && e.completed === e.total)
        batches.delete(id);
    },
    inFlightTotal() {
      let n = 0;
      for (const e of batches.values())
        n += e.inFlight;
      return n;
    },
    pipelineSize() {
      let n = 0;
      for (const e of batches.values())
        n += e.total - e.completed;
      return n;
    }
  };
}
function createWaiter() {
  const make = () => {
    let signal;
    const promise2 = new Promise((r) => {
      signal = r;
    });
    return { promise: promise2, signal };
  };
  let current = make();
  return {
    wait: () => current.promise,
    notifyAll: () => {
      const prev = current;
      current = make();
      prev.signal();
    }
  };
}
function addToMap(m, key, value) {
  const existing = m.get(key) ?? [];
  m.set(key, [...existing, value]);
}
async function runBatchedDrainPipeline(options) {
  const {
    concurrency,
    maxItems,
    leaseSize,
    fetchBatch,
    processItem,
    ackItem,
    releaseItems
  } = options;
  const tracker = createBatchTracker();
  const waiter = createWaiter();
  const accumulated = [];
  const pendingReleases = /* @__PURE__ */ new Map;
  const queue = [];
  let totalProcessed = 0;
  let aborted = false;
  let exhausted = false;
  let fetchInProgress = false;
  let fetchError = undefined;
  async function tryFetch() {
    if (fetchInProgress || exhausted || aborted)
      return;
    const remainingCap = maxItems !== undefined ? maxItems - totalProcessed - tracker.pipelineSize() : Number.POSITIVE_INFINITY;
    if (remainingCap <= 0)
      return;
    const requestedSize = Math.min(remainingCap, leaseSize);
    fetchInProgress = true;
    try {
      const result = await fetchBatch(requestedSize);
      if (result === "exhausted") {
        exhausted = true;
        return;
      }
      tracker.addBatch(result.id, result.items.length);
      for (const item of result.items) {
        queue.push({ item, batchId: result.id });
      }
    } catch (err) {
      fetchError = err;
      exhausted = true;
    } finally {
      fetchInProgress = false;
      waiter.notifyAll();
    }
  }
  async function processQueueEntry(entry) {
    tracker.markInFlight(entry.batchId);
    try {
      const result = await processItem(entry.item);
      accumulated.push(result.value);
      totalProcessed++;
      if (result.action === "release") {
        addToMap(pendingReleases, entry.batchId, entry.item.id);
      }
      if (result.abort)
        aborted = true;
      if (result.action === "ack") {
        await ackItem(entry.batchId, entry.item.id);
      }
    } finally {
      tracker.markCompleted(entry.batchId);
      tracker.finalizeIfDone(entry.batchId);
      waiter.notifyAll();
    }
  }
  async function worker() {
    while (true) {
      if (aborted)
        return;
      if (maxItems !== undefined && totalProcessed >= maxItems)
        return;
      const entry = queue.shift();
      if (entry !== undefined) {
        if (tracker.pipelineSize() < concurrency && !fetchInProgress && !exhausted) {
          tryFetch();
        }
        await processQueueEntry(entry);
        continue;
      }
      if (!exhausted && !fetchInProgress)
        tryFetch();
      if (queue.length === 0 && !fetchInProgress && (exhausted || aborted) && tracker.inFlightTotal() === 0) {
        return;
      }
      await waiter.wait();
    }
  }
  await tryFetch();
  if (fetchError !== undefined)
    throw fetchError;
  let cleanupError = undefined;
  try {
    if (!exhausted || queue.length > 0) {
      let firstWorkerError = undefined;
      const workers = Array.from({ length: concurrency }, () => worker().catch((err) => {
        if (firstWorkerError === undefined)
          firstWorkerError = err;
      }));
      await Promise.all(workers);
      if (firstWorkerError !== undefined)
        throw firstWorkerError;
    }
    if (fetchError !== undefined)
      throw fetchError;
  } finally {
    while (queue.length > 0) {
      const entry = queue.shift();
      addToMap(pendingReleases, entry.batchId, entry.item.id);
    }
    for (const [batchId, itemIds] of pendingReleases) {
      try {
        await releaseItems(batchId, itemIds);
      } catch (err) {
        cleanupError ?? (cleanupError = err);
      }
    }
  }
  if (cleanupError !== undefined)
    throw cleanupError;
  return accumulated;
}
var nonRetryableDrainErrors = /* @__PURE__ */ new WeakSet;
function markNonRetryableDrainError(err) {
  if (typeof err === "object" && err !== null) {
    nonRetryableDrainErrors.add(err);
  }
  return err;
}
function isNonRetryableDrainError(err) {
  return typeof err === "object" && err !== null && nonRetryableDrainErrors.has(err);
}
function isLeaseExpiredError(err) {
  if (!isZapierValidationError(err))
    return false;
  return err.errors?.some((e) => e.code === "lease_expired") ?? false;
}
async function runDrainPass(options) {
  const {
    imports,
    inboxId,
    onMessage,
    concurrency,
    leaseLimit,
    leaseSeconds,
    maxMessages,
    releaseOnError,
    continueOnError,
    onError,
    signal
  } = options;
  let firstFetch = options.firstFetch;
  let abortedFromCallback = false;
  let handlerErrorCaptured = false;
  let firstHandlerError = undefined;
  const outcomes = await runBatchedDrainPipeline({
    concurrency,
    maxItems: maxMessages,
    leaseSize: leaseLimit,
    fetchBatch: async (requestedSize) => {
      if (signal?.aborted)
        return "exhausted";
      let lease;
      try {
        ({ data: lease } = await imports.leaseTriggerInboxMessages({
          inbox: inboxId,
          leaseLimit: requestedSize,
          leaseSeconds,
          signal
        }));
      } catch (err) {
        if (signal?.aborted && isAbortError(err))
          return "exhausted";
        throw err;
      }
      if (lease.results.length === 0) {
        if (firstFetch && lease.inbox_attributes.status === "initialization_failure") {
          throw markNonRetryableDrainError(new ZapierApiError(`Trigger inbox ${inboxId} is in initialization_failure state \u2014 inspect via getTriggerInbox.`));
        }
        firstFetch = false;
        return "exhausted";
      }
      firstFetch = false;
      if (!lease.lease_id)
        return "exhausted";
      return { id: lease.lease_id, items: lease.results };
    },
    processItem: async (message) => {
      if (signal?.aborted) {
        return {
          value: message,
          action: "release",
          abort: true
        };
      }
      try {
        await onMessage(message);
        return { value: message, action: "ack" };
      } catch (err) {
        let action = "ignore";
        let abort = false;
        if (isZapierAbortDrainSignal(err)) {
          abort = true;
          abortedFromCallback = true;
          if (releaseOnError)
            action = "release";
        } else if (isZapierReleaseTriggerMessageSignal(err)) {
          action = "release";
        } else if (releaseOnError) {
          action = "release";
        }
        if (onError && !isZapierSignal(err)) {
          try {
            await onError(err, message);
          } catch {}
        }
        if (!continueOnError && !isZapierSignal(err)) {
          if (!handlerErrorCaptured) {
            firstHandlerError = err;
            handlerErrorCaptured = true;
          }
          abort = true;
        }
        return { value: message, action, abort };
      }
    },
    ackItem: async (leaseId, messageId) => {
      try {
        await imports.ackTriggerInboxMessages({
          inbox: inboxId,
          lease: leaseId,
          messages: [messageId]
        });
      } catch (err) {
        if (!isLeaseExpiredError(err))
          throw err;
      }
    },
    releaseItems: async (leaseId, messageIds) => {
      try {
        await imports.releaseTriggerInboxMessages({
          inbox: inboxId,
          lease: leaseId,
          messages: messageIds
        });
      } catch (err) {
        if (!isLeaseExpiredError(err))
          throw err;
      }
    }
  });
  if (handlerErrorCaptured) {
    throw markNonRetryableDrainError(firstHandlerError);
  }
  return { abortedFromCallback, processed: outcomes.length };
}
function requireOnMessage(onMessage) {
  if (typeof onMessage !== "function") {
    throw new ZapierValidationError("onMessage is required.");
  }
  return onMessage;
}
function resolveConcurrencyAndLease(options) {
  const concurrency = options.concurrency ?? options.leaseLimit ?? 1;
  const leaseLimit = options.leaseLimit ?? concurrency;
  return { concurrency, leaseLimit };
}
var leaseTriggerInboxMessagesRef = declareMethod({ id: "leaseTriggerInboxMessages" });
var ackTriggerInboxMessagesRef = declareMethod({ id: "ackTriggerInboxMessages" });
var releaseTriggerInboxMessagesRef = declareMethod({ id: "releaseTriggerInboxMessages" });
var drainTriggerInboxPlugin = defineMethod({
  name: "drainTriggerInbox",
  imports: [
    apiPluginRef,
    leaseTriggerInboxMessagesRef,
    ackTriggerInboxMessagesRef,
    releaseTriggerInboxMessagesRef
  ],
  categories: triggerCategories,
  type: "create",
  itemType: "void",
  returnType: "void",
  description: "Drain an existing trigger inbox: lease currently-available messages, process each via onMessage, return when the inbox is empty, maxMessages is reached, or the abort signal fires.",
  packages: ["sdk"],
  inputSchema: DrainTriggerInboxSchema,
  output: "raw",
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const onMessage = requireOnMessage(input.onMessage);
    const { concurrency, leaseLimit } = resolveConcurrencyAndLease(input);
    const inboxId = await resolveTriggerInboxId({ api, inbox: input.inbox });
    await runDrainPass({
      imports,
      inboxId,
      onMessage,
      concurrency,
      leaseLimit,
      leaseSeconds: input.leaseSeconds,
      maxMessages: input.maxMessages,
      releaseOnError: input.releaseOnError ?? false,
      continueOnError: input.continueOnError ?? false,
      onError: input.onError,
      signal: input.signal,
      firstFetch: true
    });
  }
});
var apiClientRootPlugin = definePlugin({
  namespace: "zapier",
  name: "apiClientRoot",
  imports: [apiPlugin],
  exports: []
});
function isPermanentHttpError(err) {
  if (!isZapierError(err))
    return false;
  if (isZapierAuthenticationError(err) && err.statusCode === undefined) {
    return true;
  }
  const { statusCode } = err;
  return statusCode !== undefined && statusCode >= 400 && statusCode < 500 && statusCode !== 429;
}
async function* readInboxEvents({
  api,
  inboxId,
  signal,
  onOpen
}) {
  for await (const message of api.fetchJsonStream(`/trigger-inbox/api/v1/inboxes/${encodeURIComponent(inboxId)}/events`, { method: "GET", signal, authRequired: true, onOpen })) {
    if (!message.parsed)
      continue;
    const parsed = message.data;
    if (typeof parsed === "object" && parsed !== null && typeof parsed.inbox_id === "string" && parsed.inbox_id.toLowerCase() === inboxId.toLowerCase()) {
      yield parsed;
    }
  }
}
var SSE_RECONNECT_BACKOFF_MILLISECONDS = [500, 1000, 2000, 5000];
var DEFAULT_SAFETY_DRAIN_INTERVAL_MILLISECONDS = 300000;
var SSE_HEALTHY_CONNECTION_MILLISECONDS = 5000;
var ERROR_BACKOFF_CAP = 4;
function createDrainLatch() {
  let pending = false;
  const make = () => {
    let resolve2;
    const promise2 = new Promise((r) => {
      resolve2 = r;
    });
    return { promise: promise2, resolve: resolve2 };
  };
  let current = make();
  return {
    request() {
      pending = true;
      const prev = current;
      current = make();
      prev.resolve();
    },
    async waitForRequest() {
      if (pending) {
        pending = false;
        return;
      }
      await current.promise;
      pending = false;
    }
  };
}
async function drainRunner({
  drainOptions,
  drainRequest,
  signal,
  inboxId,
  debug
}) {
  let firstFetch = true;
  let consecutiveErrors = 0;
  let errorAttempts = 0;
  let drainDegraded = false;
  while (!signal.aborted) {
    await drainRequest.waitForRequest();
    if (signal.aborted)
      return { kind: "aborted" };
    let abortedFromCallback = false;
    try {
      ({ abortedFromCallback } = await runDrainPass({
        ...drainOptions,
        firstFetch
      }));
    } catch (error) {
      if (signal.aborted)
        return { kind: "aborted" };
      const isNonObjectThrow = typeof error !== "object" || error === null;
      if (isNonObjectThrow || isNonRetryableDrainError(error) || isPermanentHttpError(error)) {
        return { kind: "error", error };
      }
      consecutiveErrors = Math.min(consecutiveErrors + 1, ERROR_BACKOFF_CAP);
      errorAttempts += 1;
      const delay = calculateErrorBackoffMs(BASE_ERROR_BACKOFF_MILLISECONDS, consecutiveErrors);
      const statusCode = errorStatusCode(error);
      const httpPart = statusCode !== undefined ? ` (HTTP ${statusCode})` : "";
      if (!drainDegraded && consecutiveErrors >= ERROR_BACKOFF_CAP) {
        console.warn(`[zapier-sdk] Draining inbox ${inboxId}${httpPart} is failing repeatedly: ${errorMessage(error)}. Continuing to retry with backoff.`);
        drainDegraded = true;
      }
      if (debug) {
        console.error(`[zapier-sdk] Retrying drain for inbox ${inboxId} (attempt ${errorAttempts}, retry in ${delay}ms)${httpPart}: ${errorMessage(error)}`);
      }
      await sleep2(delay, signal);
      if (signal.aborted)
        return { kind: "aborted" };
      drainRequest.request();
      continue;
    }
    firstFetch = false;
    consecutiveErrors = 0;
    errorAttempts = 0;
    drainDegraded = false;
    if (abortedFromCallback)
      return { kind: "abortedFromCallback" };
  }
  return { kind: "aborted" };
}
function errorStatusCode(err) {
  return isZapierError(err) ? err.statusCode : undefined;
}
function errorMessage(err) {
  return err instanceof Error ? err.message : String(err);
}
async function sseLoop({
  api,
  inboxId,
  drainRequest,
  safetyDrainMs,
  signal,
  debug
}) {
  let attempt = 0;
  let degraded = false;
  while (!signal.aborted) {
    let connected = false;
    let connectedAt = 0;
    let transientError;
    try {
      for await (const _event of readInboxEvents({
        api,
        inboxId,
        signal,
        onOpen: () => {
          connected = true;
          connectedAt = Date.now();
          degraded = false;
          drainRequest.request();
        }
      })) {
        drainRequest.request();
      }
      if (connected && Date.now() - connectedAt >= SSE_HEALTHY_CONNECTION_MILLISECONDS) {
        attempt = 0;
      }
    } catch (err) {
      if (signal.aborted || isAbortError(err))
        return;
      if (isPermanentHttpError(err)) {
        if (!degraded) {
          const statusCode = errorStatusCode(err);
          const errorMsg = errorMessage(err);
          const httpPart = statusCode !== undefined ? ` (HTTP ${statusCode})` : "";
          console.warn(`[zapier-sdk] Real-time wake-ups for inbox ${inboxId}${httpPart} paused: ${errorMsg}. Falling back to the periodic safety drain.`);
          degraded = true;
        }
        attempt = 0;
        if (signal.aborted)
          return;
        await sleep2(safetyDrainMs, signal);
        continue;
      }
      if (connected)
        attempt = 0;
      transientError = err;
    }
    if (signal.aborted)
      return;
    const delay = SSE_RECONNECT_BACKOFF_MILLISECONDS[Math.min(attempt, SSE_RECONNECT_BACKOFF_MILLISECONDS.length - 1)];
    attempt = Math.min(attempt + 1, SSE_RECONNECT_BACKOFF_MILLISECONDS.length - 1);
    if (transientError !== undefined && debug) {
      const statusCode = errorStatusCode(transientError);
      const errorMsg = errorMessage(transientError);
      const httpPart = statusCode !== undefined ? ` (HTTP ${statusCode})` : "";
      console.error(`[zapier-sdk] Reconnecting real-time wake-ups for inbox ${inboxId} (attempt ${attempt}, retry in ${delay}ms)${httpPart}: ${errorMsg}`);
    }
    await sleep2(delay, signal);
  }
}
async function safetyTimerLoop({
  safetyDrainMs,
  drainRequest,
  signal
}) {
  while (!signal.aborted) {
    await sleep2(safetyDrainMs, signal);
    if (signal.aborted)
      return;
    drainRequest.request();
  }
}
var leaseTriggerInboxMessagesRef2 = declareMethod({ id: "leaseTriggerInboxMessages" });
var ackTriggerInboxMessagesRef2 = declareMethod({ id: "ackTriggerInboxMessages" });
var releaseTriggerInboxMessagesRef2 = declareMethod({ id: "releaseTriggerInboxMessages" });
var watchTriggerInboxPlugin = defineMethod({
  name: "watchTriggerInbox",
  imports: [
    apiPluginRef,
    sdkOptionsPluginRef,
    leaseTriggerInboxMessagesRef2,
    ackTriggerInboxMessagesRef2,
    releaseTriggerInboxMessagesRef2
  ],
  categories: triggerCategories,
  type: "create",
  itemType: "void",
  returnType: "void",
  description: "Continuously consume a trigger inbox: drain currently-available messages via onMessage, then subscribe to SSE notifications for new arrivals until aborted. A periodic safety drain runs every maxDrainIntervalSeconds (default: 300) to guarantee forward progress if SSE events are missed. Resolves cleanly on signal abort or ZapierAbortDrainSignal from a handler. Transient drain failures (5xx, 429, network blips) retry indefinitely with bounded backoff until they succeed or the watch is aborted; it rejects on a fail-fast handler error, an initialization_failure, or a permanent HTTP error. Real-time wake-up health is reported on stderr: a warning when wake-ups pause and the watch falls back to the safety drain, plus (with debug) transient reconnect notices. Persistent drain failures likewise warn once on stderr while bounded-backoff retries continue.",
  packages: ["sdk"],
  inputSchema: WatchTriggerInboxSchema,
  output: "raw",
  resolvers: { inbox: triggerInboxResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const options = imports.sdkOptions ?? {};
    const onMessage = requireOnMessage(input.onMessage);
    const { concurrency, leaseLimit } = resolveConcurrencyAndLease(input);
    const inboxId = await resolveTriggerInboxId({ api, inbox: input.inbox });
    if (input.signal?.aborted)
      return;
    const safetyDrainMs = input.maxDrainIntervalSeconds !== undefined ? input.maxDrainIntervalSeconds * 1000 : DEFAULT_SAFETY_DRAIN_INTERVAL_MILLISECONDS;
    const stop = new AbortController;
    const combined = combineAbortSignals({
      handles: [
        ...input.signal ? [{ signal: input.signal, dispose: () => {} }] : [],
        { signal: stop.signal, dispose: () => {} }
      ]
    });
    const signal = combined?.signal ?? stop.signal;
    const drainRequest = createDrainLatch();
    signal.addEventListener("abort", () => drainRequest.request(), {
      once: true
    });
    const debug = options.debug === true;
    const drainOptions = {
      imports,
      inboxId,
      onMessage,
      concurrency,
      leaseLimit,
      leaseSeconds: input.leaseSeconds,
      maxMessages: undefined,
      releaseOnError: input.releaseOnError ?? false,
      continueOnError: input.continueOnError ?? false,
      onError: input.onError,
      signal
    };
    drainRequest.request();
    const runnerDone = drainRunner({
      drainOptions,
      drainRequest,
      signal,
      inboxId,
      debug
    });
    const sseDone = sseLoop({
      api,
      inboxId,
      drainRequest,
      safetyDrainMs,
      signal,
      debug
    }).catch(() => {});
    const safetyDone = safetyTimerLoop({
      safetyDrainMs,
      drainRequest,
      signal
    }).catch(() => {});
    let end;
    try {
      end = await runnerDone;
    } finally {
      stop.abort();
      await Promise.all([sseDone, safetyDone]);
      combined?.dispose();
    }
    if (end.kind === "error")
      throw end.error;
  }
});
var ListTriggersSchema = object({
  app: AppPropertySchema.describe("App key of triggers to list (e.g., 'SlackCLIAPI' or slug like 'github')"),
  pageSize: number2().min(1).optional().describe("Number of triggers per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("List all triggers for a specific app");
var listActionsRef3 = declareMethod({ id: "listActions" });
var listTriggersPlugin = defineMethod({
  name: "listTriggers",
  imports: [listActionsRef3],
  categories: triggerCategories,
  type: "list",
  itemType: "Action",
  inputSchema: ListTriggersSchema,
  outputSchema: ActionItemSchema,
  skipOutputValidation: true,
  output: {
    type: "list",
    adaptPage: toSdkPageInput,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  formatter: actionItemFormatter,
  resolvers: { app: appKeyResolver },
  run: async ({ imports, input }) => {
    return await imports.listActions({
      ...input,
      actionType: "read"
    });
  }
});
var ListTriggerInputFieldsSchema = object({
  app: AppPropertySchema,
  action: ActionPropertySchema,
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID. Required if the trigger needs a connection to determine available fields."),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect available fields"),
  pageSize: number2().min(1).optional().describe("Number of input fields per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("Get the input fields required for a specific trigger");
var listTriggerInputFieldsPlugin = defineMethod({
  name: "listTriggerInputFields",
  imports: [listActionInputFieldsRef],
  categories: triggerCategories,
  type: "list",
  itemType: "RootField",
  inputSchema: ListTriggerInputFieldsSchema,
  outputSchema: RootFieldItemSchema,
  skipOutputValidation: true,
  output: {
    type: "list",
    adaptPage: toSdkPageInput,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  formatter: rootFieldItemFormatter,
  annotator: deriveReadOperation,
  resolvers: {
    app: appKeyResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsAllOptionalResolver,
    actionType: defineResolver({ type: "constant", value: "read" })
  },
  run: async ({ imports, input }) => {
    return await imports.listActionInputFields({
      ...input,
      actionType: "read"
    });
  }
});
var ListTriggerInputFieldChoicesSchema = object({
  app: AppPropertySchema,
  action: ActionPropertySchema,
  inputField: InputFieldPropertySchema,
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID. Required if the trigger needs a connection to populate dynamic dropdown options."),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect available choices"),
  page: number2().int().min(0).optional().describe("Page number for paginated results"),
  pageSize: number2().min(1).optional().describe("Number of choices per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("Get the available choices for a dynamic dropdown input field on a trigger");
var listActionInputFieldChoicesRef2 = declareMethod({ id: "listActionInputFieldChoices" });
var listTriggerInputFieldChoicesPlugin = defineMethod({
  name: "listTriggerInputFieldChoices",
  imports: [listActionInputFieldChoicesRef2],
  categories: triggerCategories,
  type: "list",
  itemType: "InputFieldChoice",
  inputSchema: ListTriggerInputFieldChoicesSchema,
  outputSchema: InputFieldChoiceItemSchema,
  skipOutputValidation: true,
  output: {
    type: "list",
    adaptPage: toSdkPageInput,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  formatter: inputFieldChoiceItemFormatter,
  annotator: deriveReadOperation,
  resolvers: {
    app: appKeyResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputField: inputFieldKeyResolver,
    inputs: inputsAllOptionalResolver,
    actionType: defineResolver({ type: "constant", value: "read" })
  },
  run: async ({ imports, input }) => {
    return await imports.listActionInputFieldChoices({
      ...input,
      actionType: "read"
    });
  }
});
var GetTriggerInputFieldsSchemaSchema = object({
  app: AppPropertySchema.describe("App key (e.g., 'SlackCLIAPI' or slug like 'github') to get the input schema for"),
  action: ActionPropertySchema.describe("Trigger action key to get the input schema for"),
  connection: ConnectionPropertySchema.optional().describe("Connection alias or connection ID. Required if the trigger needs a connection to determine available fields."),
  inputs: InputsPropertySchema.optional().describe("Current input values that may affect the schema (e.g., when fields depend on other field values)")
}).describe("Get the JSON Schema representation of input fields for a trigger. Returns a JSON Schema object describing the structure, types, and validation rules for the trigger's input parameters.");
var getActionInputFieldsSchemaRef = declareMethod({ id: "getActionInputFieldsSchema" });
var getTriggerInputFieldsSchemaPlugin = defineMethod({
  name: "getTriggerInputFieldsSchema",
  imports: [getActionInputFieldsSchemaRef],
  categories: triggerCategories,
  type: "function",
  inputSchema: GetTriggerInputFieldsSchemaSchema,
  output: "raw",
  annotator: deriveReadOperation,
  resolvers: {
    app: appKeyResolver,
    action: actionKeyResolver,
    connection: connectionIdResolver,
    inputs: inputsAllOptionalResolver,
    actionType: defineResolver({ type: "constant", value: "read" })
  },
  run: async ({ imports, input }) => imports.getActionInputFieldsSchema({
    ...input,
    actionType: "read"
  })
});
var TableApiItemSchema = object({
  id: string2(),
  name: string2(),
  description: string2().nullable().optional(),
  created_at: string2(),
  edited_at: string2(),
  kind: _enum(["table", "virtual_table"]),
  owner_account_id: number2(),
  owner_account_public_id: string2().optional(),
  owner_user_id: number2().nullable().optional(),
  owner_zapier_customuser_id: number2(),
  owner_zapier_customuser_public_id: string2().optional(),
  parent_table_id: string2().nullable().optional()
});
var ListTablesApiResponseSchema = object({
  data: array(TableApiItemSchema),
  links: object({
    next: string2().nullable().optional()
  }).optional()
});
var TableItemSchema = object({
  id: string2(),
  name: string2(),
  description: string2().optional(),
  created_at: string2(),
  edited_at: string2(),
  kind: _enum(["table", "virtual_table"]),
  account_id: string2(),
  profile_id: string2(),
  parent_table_id: string2().optional()
});
var ListTablesOptionsSchema = object({
  tables: TablesPropertySchema.optional(),
  tableIds: array(string2()).optional().describe("Filter by specific table IDs").meta({ deprecated: true }),
  kind: _enum(["table", "virtual_table", "both"]).optional().describe("Filter by table type"),
  search: string2().optional().describe("Search term to filter tables by name"),
  owner: string2().optional().describe('Filter by table owner. Use "me" for the current user, or a numeric user ID. Requires includeShared to be true.'),
  includeShared: boolean2().optional().describe("Include tables shared with you. Without this, only your own tables are returned."),
  pageSize: number2().min(1).optional().describe("Number of tables per page"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from")
}).describe("List tables available to the authenticated user");
var ListTablesInternalOptionsSchema = ListTablesOptionsSchema.extend({
  includePersonal: boolean2().optional().describe("Include your own tables (default true). Set false with includeShared to list only tables shared with you.")
});
var listTablesInternalPlugin = defineMethod({
  name: "listTablesInternal",
  imports: [apiPluginRef, capabilitiesPluginRef],
  inputSchema: ListTablesInternalOptionsSchema,
  output: {
    type: "list",
    adaptPage: adaptZapierPage,
    defaultPageSize: DEFAULT_PAGE_SIZE
  },
  run: async ({ imports, input }) => {
    const includePersonal = input.includePersonal ?? true;
    const includeShared = input.includeShared ?? false;
    if (includeShared) {
      await imports.capabilities.checkCapability("canIncludeSharedTables");
    }
    if (!includePersonal && !includeShared) {
      return { data: [] };
    }
    const api = imports.api;
    const searchParams = {};
    if (input.pageSize !== undefined) {
      searchParams.limit = input.pageSize.toString();
    }
    const tableIds = "tables" in input && input.tables ? input.tables : input.tableIds;
    if (tableIds && tableIds.length > 0) {
      searchParams.ids = tableIds.join(",");
    }
    if (input.kind) {
      searchParams.kind = input.kind;
    }
    if (input.search) {
      searchParams.q = input.search;
    }
    if (input.owner && input.owner !== "me" && !includeShared) {
      throw new ZapierValidationError('The "owner" option requires "includeShared" to be true. Without includeShared, only your own tables are returned.');
    }
    const owner = includeShared ? input.owner : "me";
    const needsProfileId = owner === "me" || !includePersonal && includeShared;
    const profileId = needsProfileId ? (await api.get("/zapier/api/v4/profile/", {
      authRequired: true
    })).id : undefined;
    if (owner) {
      searchParams.owner_customuser_id = owner === "me" ? String(profileId) : owner;
    }
    if (input.cursor) {
      searchParams.offset = input.cursor;
    }
    const rawResponse = await api.get("/tables/api/v1/tables", {
      searchParams,
      authRequired: true
    });
    const response = ListTablesApiResponseSchema.parse(rawResponse);
    const apiItems = includePersonal ? response.data : response.data.filter((item) => item.owner_zapier_customuser_id !== profileId);
    return {
      data: apiItems.map(transformTableItem),
      links: response.links
    };
  }
});
var tableCategories = ["table"];
var listTablesPlugin = defineMethod({
  name: "listTables",
  imports: [listTablesInternalPlugin],
  categories: tableCategories,
  itemType: "Table",
  inputSchema: ListTablesOptionsSchema,
  outputSchema: TableItemSchema,
  skipOutputValidation: true,
  output: { type: "list", adaptPage: toSdkPageInput },
  run: async ({ imports, input }) => {
    return await imports.listTablesInternal({
      ...input,
      includePersonal: undefined
    });
  }
});
var GetTableApiResponseSchema = object({
  data: TableApiItemSchema
});
var GetTableDescription = "Get detailed information about a specific table";
var GetTableOptionsSchema = object({
  table: TablePropertySchema
}).describe(GetTableDescription).meta({ aliases: { tableId: "table" } });
var GetTableOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table to retrieve")
});
var GetTableOptionsInputSchema = union([GetTableOptionsSchema, GetTableOptionsSchemaDeprecated]).describe(GetTableDescription);
var getTablePlugin = defineMethod({
  name: "getTable",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Table",
  inputSchema: GetTableOptionsInputSchema,
  outputSchema: TableItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { table: tableIdResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const rawResponse = await api.get(`/tables/api/v1/tables/${tableId}`, {
      authRequired: true,
      resource: { type: "table", id: tableId }
    });
    const response = GetTableApiResponseSchema.parse(rawResponse);
    return { data: transformTableItem(response.data) };
  }
});
var DeleteTableDescription = "Delete a table by its ID";
var DeleteTableOptionsSchema = object({
  table: TablePropertySchema
}).describe(DeleteTableDescription).meta({ aliases: { tableId: "table" } });
var DeleteTableOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table to delete")
});
var DeleteTableOptionsInputSchema = union([DeleteTableOptionsSchema, DeleteTableOptionsSchemaDeprecated]).describe(DeleteTableDescription);
var deleteTablePlugin = defineMethod({
  name: "deleteTable",
  imports: [apiPluginRef, capabilitiesPluginRef],
  categories: tableCategories,
  itemType: "Table",
  type: "delete",
  inputSchema: DeleteTableOptionsInputSchema,
  output: "raw",
  resolvers: { table: tableIdResolver },
  confirm: "delete",
  run: async ({ imports, input }) => {
    await imports.capabilities.checkCapability("canDeleteTables");
    const tableId = "table" in input ? input.table : input.tableId;
    await imports.api.delete(`/tables/api/v1/tables/${tableId}`, undefined, {
      authRequired: true,
      resource: { type: "table", id: tableId }
    });
    return { success: true };
  }
});
var CreateTableApiResponseSchema = object({
  data: TableApiItemSchema
});
var CreateTableOptionsSchema = object({
  name: string2().min(1).describe("The name for the new table"),
  description: string2().optional().describe("An optional description of the table")
}).describe("Create a new table");
var createTablePlugin = defineMethod({
  name: "createTable",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Table",
  type: "create",
  inputSchema: CreateTableOptionsSchema,
  outputSchema: TableItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { name: tableNameResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const rawResponse = await api.post("/tables/api/v1/tables", { name: input.name, description: input.description }, { authRequired: true });
    const response = CreateTableApiResponseSchema.parse(rawResponse);
    return { data: transformTableItem(response.data) };
  }
});
var tableFieldItemFormatter = defineFormatter({
  format: ({ item }) => ({
    title: item.name,
    hint: item.id,
    details: [{ text: `Type: ${item.type}`, style: "dim" }]
  })
});
var listTableFieldsPlugin = defineMethod({
  name: "listTableFields",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Field",
  type: "list",
  inputSchema: ListTableFieldsOptionsInputSchema,
  outputSchema: FieldItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: tableFieldItemFormatter,
  resolvers: { table: tableIdResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const fieldKeys = "fields" in input ? input.fields : input.fieldKeys;
    const searchParams = {};
    if (fieldKeys && fieldKeys.length > 0) {
      const numericIds = await resolveFieldKeys({ api, tableId, fieldKeys });
      searchParams.field_ids = numericIds.join(",");
    }
    if (input.trash) {
      searchParams.trash = input.trash;
    }
    const rawResponse = await api.get(`/tables/api/v1/tables/${tableId}/fields`, {
      searchParams: Object.keys(searchParams).length > 0 ? searchParams : undefined,
      authRequired: true,
      resource: { type: "table", id: tableId }
    });
    const response = ListTableFieldsApiResponseSchema.parse(rawResponse);
    return { data: response.data.map(transformFieldItem) };
  }
});
var FieldChangesetItemSchema = object({
  new: FieldApiItemSchema,
  old: FieldApiItemSchema.nullable(),
  kind: _enum(["created", "updated", "deleted"])
});
var CreateTableFieldsApiResponseSchema = object({
  data: array(FieldChangesetItemSchema),
  meta: object({
    did_change: boolean2()
  }).optional()
});
var NewFieldSchema = object({
  type: FieldTypeSchema.describe("The data type of the field"),
  name: string2().min(1).describe("The display name of the field"),
  options: record(string2(), unknown()).optional().describe("Data configuration options for the field"),
  config: record(string2(), unknown()).optional().describe("Display configuration for the field")
});
var CreateTableFieldsDescription = "Create one or more fields in a table";
var CreateTableFieldsBase = object({
  fields: array(NewFieldSchema).min(1).describe("Array of field definitions to create")
});
var CreateTableFieldsOptionsSchema = object({
  table: TablePropertySchema
}).merge(CreateTableFieldsBase).describe(CreateTableFieldsDescription).meta({ aliases: { tableId: "table" } });
var CreateTableFieldsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table")
}).merge(CreateTableFieldsBase);
var CreateTableFieldsOptionsInputSchema = union([
  CreateTableFieldsOptionsSchema,
  CreateTableFieldsOptionsSchemaDeprecated
]).describe(CreateTableFieldsDescription);
var createTableFieldsPlugin = defineMethod({
  name: "createTableFields",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Field",
  type: "create",
  returnType: "FieldItem[]",
  inputSchema: CreateTableFieldsOptionsInputSchema,
  outputSchema: FieldItemSchema,
  skipOutputValidation: true,
  output: "item",
  formatter: tableFieldItemFormatter,
  resolvers: { table: tableIdResolver, fields: tableFieldsResolver },
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const rawResponse = await api.post(`/tables/api/v1/tables/${tableId}/fields`, { new_fields: input.fields }, { authRequired: true, resource: { type: "table", id: tableId } });
    const response = CreateTableFieldsApiResponseSchema.parse(rawResponse);
    return {
      data: response.data.map((changeset) => transformFieldItem(changeset.new))
    };
  }
});
var DeleteTableFieldsDescription = "Delete one or more fields from a table";
var DeleteTableFieldsOptionsSchema = object({
  table: TablePropertySchema,
  fields: FieldsPropertySchema.min(1)
}).describe(DeleteTableFieldsDescription).meta({ aliases: { tableId: "table", fieldKeys: "fields" } });
var DeleteTableFieldsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table"),
  fieldKeys: array(union([string2(), number2()])).min(1).describe('Fields to delete. Accepts field names (e.g., "Email") or IDs (e.g., "f6", "6", or 6).')
});
var DeleteTableFieldsOptionsInputSchema = union([
  DeleteTableFieldsOptionsSchema,
  DeleteTableFieldsOptionsSchemaDeprecated
]).describe(DeleteTableFieldsDescription);
var deleteTableFieldsPlugin = defineMethod({
  name: "deleteTableFields",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Field",
  type: "delete",
  inputSchema: DeleteTableFieldsOptionsInputSchema,
  output: "raw",
  resolvers: { table: tableIdResolver, fields: tableFieldIdsResolver },
  confirm: "delete",
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const fieldKeys = "fields" in input ? input.fields : input.fieldKeys;
    const numericFieldIds = await resolveFieldKeys({ api, tableId, fieldKeys });
    await api.delete(`/tables/api/v1/tables/${tableId}/fields`, { field_ids: numericFieldIds }, { authRequired: true, resource: { type: "table", id: tableId } });
    return { success: true };
  }
});
var RecordApiItemSchema = object({
  id: string2().regex(/^[A-Z0-9]{26}$/, "Record ID must be a valid ULID"),
  data: record(string2(), unknown()),
  created_at: string2(),
  edited_at: string2(),
  schema_revision_id: number2(),
  errors: record(string2(), unknown()).nullable().optional(),
  orig_data: record(string2(), unknown()).nullable().optional(),
  is_source_record: boolean2().nullable().optional(),
  deleted_at: string2().nullable().optional()
});
var RecordItemSchema = object({
  id: string2(),
  data: record(string2(), unknown()),
  created_at: string2(),
  edited_at: string2(),
  deleted_at: string2().nullable().optional()
});
var GetTableRecordApiResponseSchema = object({
  data: RecordApiItemSchema
});
var GetTableRecordDescription = "Get a single record from a table by ID";
var GetTableRecordOptionsBaseSchema = object({
  keyMode: KeyModeSchema
});
var GetTableRecordOptionsSchema = object({
  table: TablePropertySchema,
  record: RecordPropertySchema
}).merge(GetTableRecordOptionsBaseSchema).describe(GetTableRecordDescription).meta({ aliases: { tableId: "table", recordId: "record" } });
var GetTableRecordOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table"),
  recordId: string2().regex(/^[A-Z0-9]{26}$/, "Record ID must be a valid ULID").describe("The unique identifier of the record")
}).merge(GetTableRecordOptionsBaseSchema);
var GetTableRecordOptionsInputSchema = union([GetTableRecordOptionsSchema, GetTableRecordOptionsSchemaDeprecated]).describe(GetTableRecordDescription);
var listTableFieldsRef5 = declareMethod({ id: "listTableFields" });
var tableRecordFormatter = defineFormatter({
  imports: [listTableFieldsRef5],
  getContext: async ({
    items,
    input,
    imports,
    context
  }) => {
    if (context)
      return context;
    const hasFieldIds = items.some((item) => Object.keys(item.data).some(isFieldId));
    if (!hasFieldIds)
      return {};
    const table = input.table ?? input.tableId;
    if (!table)
      return {};
    const { data: fields } = await imports.listTableFields({ table });
    return Object.fromEntries(fields.map((f) => [f.id, f.name]));
  },
  format: ({
    item,
    context: fieldLabels
  }) => ({
    title: `Record ${item.id}`,
    hint: item.id,
    details: Object.entries(item.data).map(([k, v]) => ({
      label: fieldLabels?.[k] ?? k,
      text: formatFieldValue(v),
      style: "normal"
    }))
  })
});
var getTableRecordPlugin = defineMethod({
  name: "getTableRecord",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Record",
  inputSchema: GetTableRecordOptionsInputSchema,
  outputSchema: RecordItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { table: tableIdResolver, record: tableRecordIdResolver },
  formatter: tableRecordFormatter,
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const recordId = "record" in input ? input.record : input.recordId;
    const rawResponse = await api.get(`/tables/api/v1/tables/${tableId}/records/${recordId}`, { authRequired: true, resource: { type: "record", id: recordId } });
    const response = GetTableRecordApiResponseSchema.parse(rawResponse);
    const translator = await createFieldKeyTranslator({
      api,
      tableId,
      keyMode: input.keyMode
    });
    return {
      data: {
        ...transformRecordItem(response.data),
        data: translator.translateOutput(response.data.data)
      }
    };
  }
});
var ListTableRecordsApiResponseSchema = object({
  data: array(RecordApiItemSchema),
  meta: object({
    pagination: object({
      start_cursor: string2().nullable().optional(),
      end_cursor: string2().nullable().optional(),
      has_more: boolean2().optional(),
      has_less: boolean2().optional()
    }).optional()
  }).optional()
});
var FilterOperatorSchema = _enum([
  "exact",
  "different",
  "contains",
  "icontains",
  "gte",
  "gt",
  "lt",
  "lte",
  "range",
  "in",
  "isnull",
  "startswith",
  "search",
  "is_within"
]);
var FilterConditionSchema = object({
  fieldKey: string2().describe("The field key to filter on (e.g. f1, f2)"),
  operator: FilterOperatorSchema.describe("The comparison operator"),
  value: unknown().optional().describe("The value to compare against")
});
var SortDirectionSchema = _enum(["asc", "desc"]);
var SortConditionSchema = object({
  fieldKey: string2().describe("The field key to sort by"),
  direction: SortDirectionSchema.optional().default("asc").describe("Sort direction")
});
var ListTableRecordsDescription = "List records in a table with optional filtering and sorting";
var ListTableRecordsBase = object({
  filters: array(FilterConditionSchema).optional().describe("Filter conditions for the query"),
  sort: SortConditionSchema.optional().describe("Sort records by a field"),
  pageSize: number2().min(1).max(1000).optional().describe("Number of records per page (max 1000)"),
  maxItems: number2().min(1).optional().describe("Maximum total items to return across all pages"),
  cursor: string2().optional().describe("Cursor to start from"),
  keyMode: KeyModeSchema,
  trash: TrashSchema
});
var ListTableRecordsOptionsSchema = object({
  table: TablePropertySchema
}).merge(ListTableRecordsBase).describe(ListTableRecordsDescription).meta({ aliases: { tableId: "table" } });
var ListTableRecordsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table")
}).merge(ListTableRecordsBase);
var ListTableRecordsOptionsInputSchema = union([
  ListTableRecordsOptionsSchema,
  ListTableRecordsOptionsSchemaDeprecated
]).describe(ListTableRecordsDescription);
var listTableRecordsPlugin = defineMethod({
  name: "listTableRecords",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Record",
  inputSchema: ListTableRecordsOptionsInputSchema,
  outputSchema: RecordItemSchema,
  skipOutputValidation: true,
  output: { type: "list", defaultPageSize: DEFAULT_PAGE_SIZE },
  resolvers: {
    table: tableIdResolver,
    filters: tableFiltersResolver,
    sort: tableSortResolver
  },
  formatter: tableRecordFormatter,
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const translator = await createFieldKeyTranslator({
      api,
      tableId,
      keyMode: input.keyMode
    });
    const body = {};
    if (input.pageSize !== undefined) {
      body.limit = input.pageSize;
    }
    if (input.filters) {
      body.filters = input.filters.map((f) => ({
        key: translator.translateFieldKey(f.fieldKey),
        operator: f.operator,
        value: f.value
      }));
    }
    if (input.sort) {
      body.orders = [
        {
          key: translator.translateFieldKey(input.sort.fieldKey),
          direction: input.sort.direction
        }
      ];
    }
    if (input.cursor) {
      body.cursor_query = {
        query_type: "window",
        start_cursor: input.cursor
      };
    }
    const searchParams = {
      allow_nested_queries: "true"
    };
    if (input.trash) {
      searchParams.trash = input.trash;
    }
    const rawResponse = await api.post(`/tables/api/v1/tables/${tableId}/records/query`, body, {
      searchParams,
      authRequired: true,
      resource: { type: "table", id: tableId }
    });
    throwOnResponseErrors(rawResponse);
    const response = ListTableRecordsApiResponseSchema.parse(rawResponse);
    const pagination = response.meta?.pagination;
    const nextCursor = pagination?.has_more && pagination.end_cursor ? pagination.end_cursor : undefined;
    return {
      data: response.data.map((item) => ({
        ...transformRecordItem(item),
        data: translator.translateOutput(item.data)
      })),
      nextCursor
    };
  }
});
var RecordChangesetSchema = object({
  change_id: string2(),
  old: RecordApiItemSchema.nullable(),
  new: RecordApiItemSchema,
  changed_field_ids: array(number2()).nullable(),
  record_id: string2()
});
var CreateTableRecordsApiResponseSchema = object({
  data: array(RecordChangesetSchema)
});
var NewRecordSchema = object({
  data: record(string2(), unknown()).describe("The field values for the record, keyed by field ID")
});
var CreateTableRecordsDescription = "Create one or more records in a table";
var CreateTableRecordsBase = object({
  records: array(NewRecordSchema).min(1).max(100).describe("Array of records to create (max 100)"),
  keyMode: KeyModeSchema
});
var CreateTableRecordsOptionsSchema = object({
  table: TablePropertySchema
}).merge(CreateTableRecordsBase).describe(CreateTableRecordsDescription).meta({ aliases: { tableId: "table" } });
var CreateTableRecordsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table")
}).merge(CreateTableRecordsBase);
var CreateTableRecordsOptionsInputSchema = union([
  CreateTableRecordsOptionsSchema,
  CreateTableRecordsOptionsSchemaDeprecated
]).describe(CreateTableRecordsDescription);
var createTableRecordsPlugin = defineMethod({
  name: "createTableRecords",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Record",
  type: "create",
  returnType: "RecordItem[]",
  inputSchema: CreateTableRecordsOptionsInputSchema,
  outputSchema: RecordItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { table: tableIdResolver, records: tableRecordsResolver },
  formatter: tableRecordFormatter,
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const translator = await createFieldKeyTranslator({
      api,
      tableId,
      keyMode: input.keyMode
    });
    const rawResponse = await api.post(`/tables/api/v1/tables/${tableId}/records`, {
      new_records: input.records.map((record2) => ({
        data: translator.translateInput(record2.data)
      }))
    }, { authRequired: true, resource: { type: "table", id: tableId } });
    throwOnResponseErrors(rawResponse);
    const response = CreateTableRecordsApiResponseSchema.parse(rawResponse);
    for (const changeset of response.data) {
      throwOnRecordErrors(changeset.new);
    }
    return {
      data: response.data.map((changeset) => ({
        ...transformRecordItem(changeset.new),
        data: translator.translateOutput(changeset.new.data)
      }))
    };
  }
});
var DeleteTableRecordsDescription = "Delete one or more records from a table";
var DeleteTableRecordsOptionsSchema = object({
  table: TablePropertySchema,
  records: RecordsPropertySchema
}).describe(DeleteTableRecordsDescription).meta({ aliases: { tableId: "table", recordIds: "records" } });
var DeleteTableRecordsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table"),
  recordIds: array(string2().regex(/^[A-Z0-9]{26}$/, "Record ID must be a valid ULID")).min(1).max(100).describe("Array of record IDs to delete (max 100)")
});
var DeleteTableRecordsOptionsInputSchema = union([
  DeleteTableRecordsOptionsSchema,
  DeleteTableRecordsOptionsSchemaDeprecated
]).describe(DeleteTableRecordsDescription);
var deleteTableRecordsPlugin = defineMethod({
  name: "deleteTableRecords",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Record",
  type: "delete",
  inputSchema: DeleteTableRecordsOptionsInputSchema,
  output: "raw",
  resolvers: { table: tableIdResolver, records: tableRecordIdsResolver },
  confirm: "delete",
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const recordIds = "records" in input ? input.records : input.recordIds;
    await api.delete(`/tables/api/v1/tables/${tableId}/records`, { record_ids: recordIds }, { authRequired: true, resource: { type: "table", id: tableId } });
    return { success: true };
  }
});
var RecordChangesetSchema2 = object({
  change_id: string2(),
  old: RecordApiItemSchema.nullable(),
  new: RecordApiItemSchema,
  changed_field_ids: array(number2()).nullable(),
  record_id: string2()
});
var UpdateTableRecordsApiResponseSchema = object({
  data: array(RecordChangesetSchema2)
});
var UpdateRecordSchema = object({
  id: string2().describe("The record ID to update"),
  data: record(string2(), unknown()).describe("The field values to update, keyed by field key")
});
var UpdateTableRecordsDescription = "Update one or more records in a table";
var UpdateTableRecordsBase = object({
  records: array(UpdateRecordSchema).min(1).max(100).describe("Array of records to update (max 100)"),
  keyMode: KeyModeSchema
});
var UpdateTableRecordsOptionsSchema = object({
  table: TablePropertySchema
}).merge(UpdateTableRecordsBase).describe(UpdateTableRecordsDescription).meta({ aliases: { tableId: "table" } });
var UpdateTableRecordsOptionsSchemaDeprecated = object({
  tableId: string2().regex(/^[A-Z0-9]{26}$/, "Table ID must be a valid ULID").describe("The unique identifier of the table")
}).merge(UpdateTableRecordsBase);
var UpdateTableRecordsOptionsInputSchema = union([
  UpdateTableRecordsOptionsSchema,
  UpdateTableRecordsOptionsSchemaDeprecated
]).describe(UpdateTableRecordsDescription);
var updateTableRecordsPlugin = defineMethod({
  name: "updateTableRecords",
  imports: [apiPluginRef],
  categories: tableCategories,
  itemType: "Record",
  type: "update",
  returnType: "RecordItem[]",
  inputSchema: UpdateTableRecordsOptionsInputSchema,
  outputSchema: RecordItemSchema,
  skipOutputValidation: true,
  output: "item",
  resolvers: { table: tableIdResolver, records: tableUpdateRecordsResolver },
  formatter: tableRecordFormatter,
  run: async ({ imports, input }) => {
    const api = imports.api;
    const tableId = "table" in input ? input.table : input.tableId;
    const translator = await createFieldKeyTranslator({
      api,
      tableId,
      keyMode: input.keyMode
    });
    const rawResponse = await api.patch(`/tables/api/v1/tables/${tableId}/records`, {
      updated_records: input.records.map((record2) => ({
        id: record2.id,
        data: translator.translateInput(record2.data)
      }))
    }, { authRequired: true, resource: { type: "table", id: tableId } });
    throwOnResponseErrors(rawResponse);
    const response = UpdateTableRecordsApiResponseSchema.parse(rawResponse);
    for (const changeset of response.data) {
      throwOnRecordErrors(changeset.new);
    }
    return {
      data: response.data.map((changeset) => ({
        ...transformRecordItem(changeset.new),
        data: translator.translateOutput(changeset.new.data)
      }))
    };
  }
});
var DEFAULT_RETRY_ATTEMPTS = 2;
var DEFAULT_RETRY_DELAY_MILLISECONDS = 300;
function createHttpTransport(config) {
  const delay = async (ms) => {
    return new Promise((resolve2) => {
      const timer = setTimeout(resolve2, ms);
      if (typeof timer.unref === "function") {
        timer.unref();
      }
    });
  };
  const emitWithRetry = async (subject, event, attemptsLeft) => {
    try {
      const payload = {
        subject,
        properties: event
      };
      const response = await fetch(config.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...config.headers
        },
        body: JSON.stringify(payload)
      });
      if (!response.ok && attemptsLeft > 1) {
        await delay(config.retryDelayMs || DEFAULT_RETRY_DELAY_MILLISECONDS);
        return emitWithRetry(subject, event, attemptsLeft - 1);
      }
    } catch (error) {
      if (attemptsLeft > 1) {
        await delay(config.retryDelayMs || DEFAULT_RETRY_DELAY_MILLISECONDS);
        return emitWithRetry(subject, event, attemptsLeft - 1);
      }
      throw error;
    }
  };
  return {
    async emit(subject, event) {
      try {
        await emitWithRetry(subject, event, config.retryAttempts || DEFAULT_RETRY_ATTEMPTS);
      } catch {}
    }
  };
}
function createConsoleTransport() {
  return {
    async emit(subject, event) {
      try {
        console.error("[SDK Telemetry]", JSON.stringify({ subject, properties: event }, null, 2));
      } catch {}
    }
  };
}
function createNoopTransport() {
  return {
    async emit(_subject, _event) {}
  };
}
function createTransport(config) {
  try {
    switch (config.type) {
      case "http":
        if (!config.endpoint) {
          throw new Error("HTTP transport requires endpoint");
        }
        return createHttpTransport({
          endpoint: config.endpoint,
          headers: config.headers,
          retryAttempts: config.retryAttempts,
          retryDelayMs: config.retryDelayMs
        });
      case "console":
        return createConsoleTransport();
      case "noop":
      default:
        return createNoopTransport();
    }
  } catch {
    return createNoopTransport();
  }
}
var osModule = null;
try {
  osModule = __require2("os");
} catch {
  osModule = null;
}
function generateEventId() {
  return crypto.randomUUID();
}
function getCurrentTimestamp() {
  return Date.now();
}
function getReleaseId() {
  return globalThis.process?.env?.SDK_RELEASE_ID || "development";
}
function getOsInfo() {
  if (!osModule) {
    return { platform: null, release: null, architecture: null };
  }
  try {
    return {
      platform: osModule.platform() || null,
      release: osModule.release() || null,
      architecture: osModule.arch() || null
    };
  } catch {
    return { platform: null, release: null, architecture: null };
  }
}
function getPlatformVersions() {
  const versions = {};
  if (typeof globalThis.process?.versions === "object") {
    for (const [key, value] of Object.entries(globalThis.process.versions)) {
      versions[key] = value || null;
    }
  }
  return versions;
}
function isCi() {
  return !!(globalThis.process?.env?.CI || globalThis.process?.env?.CONTINUOUS_INTEGRATION || globalThis.process?.env?.GITHUB_ACTIONS || globalThis.process?.env?.JENKINS_URL || globalThis.process?.env?.GITLAB_CI || globalThis.process?.env?.CIRCLECI || globalThis.process?.env?.TRAVIS || globalThis.process?.env?.BUILDKITE || globalThis.process?.env?.DRONE || globalThis.process?.env?.BITBUCKET_PIPELINES_UUID);
}
function getCiPlatform() {
  if (globalThis.process?.env?.GITHUB_ACTIONS)
    return "github-actions";
  if (globalThis.process?.env?.JENKINS_URL)
    return "jenkins";
  if (globalThis.process?.env?.GITLAB_CI)
    return "gitlab-ci";
  if (globalThis.process?.env?.CIRCLECI)
    return "circleci";
  if (globalThis.process?.env?.TRAVIS)
    return "travis";
  if (globalThis.process?.env?.BUILDKITE)
    return "buildkite";
  if (globalThis.process?.env?.DRONE)
    return "drone";
  if (globalThis.process?.env?.BITBUCKET_PIPELINES_UUID)
    return "bitbucket-pipelines";
  if (globalThis.process?.env?.CI || globalThis.process?.env?.CONTINUOUS_INTEGRATION)
    return "unknown-ci";
  return null;
}
function getMemoryUsage() {
  if (globalThis.process?.memoryUsage) {
    const usage = globalThis.process.memoryUsage();
    return usage.rss || null;
  }
  return null;
}
function getCpuTime() {
  if (globalThis.process?.cpuUsage) {
    const usage = globalThis.process.cpuUsage();
    return Math.round((usage.user + usage.system) / 1000);
  }
  return null;
}
function getTtyContext() {
  try {
    const proc = globalThis.process;
    if (!proc)
      return { stdin_is_tty: null, stdout_is_tty: null };
    return {
      stdin_is_tty: proc.stdin?.isTTY === true,
      stdout_is_tty: proc.stdout?.isTTY === true
    };
  } catch {
    return { stdin_is_tty: null, stdout_is_tty: null };
  }
}
function createBaseEvent(context = {}) {
  return {
    event_id: generateEventId(),
    timestamp_ms: getCurrentTimestamp(),
    release_id: getReleaseId(),
    customuser_id: context.customuser_id,
    account_id: context.account_id,
    client_id: context.client_id ?? null,
    auth_mechanism: context.auth_mechanism ?? null,
    identity_id: context.identity_id,
    visitor_id: context.visitor_id,
    correlation_id: context.correlation_id
  };
}
function buildApplicationLifecycleEvent(data, context = {}) {
  const osInfo = getOsInfo();
  const platformVersions = getPlatformVersions();
  return {
    ...createBaseEvent(context),
    selected_api: context.selected_api,
    app_id: context.app_id,
    app_version_id: context.app_version_id,
    cli_version: null,
    memory_usage_bytes: data.memory_usage_bytes ?? getMemoryUsage(),
    cpu_time_ms: data.cpu_time_ms ?? getCpuTime(),
    os_platform: osInfo.platform,
    os_release: osInfo.release,
    os_architecture: osInfo.architecture,
    platform_versions: platformVersions,
    environment: context.environment ?? (globalThis.process?.env?.NODE_ENV || null),
    is_ci_environment: isCi(),
    ci_platform: getCiPlatform(),
    ...getTtyContext(),
    agent: getAgent(),
    used_non_interactive_mode: data.used_non_interactive_mode ?? null,
    is_headless: data.is_headless ?? null,
    session_id: null,
    metadata: null,
    ...data,
    process_argv: data.process_argv ?? null,
    caller_package: context.caller_package ?? null,
    caller_package_version: context.caller_package_version ?? null,
    sdk_version: SDK_VERSION
  };
}
function buildErrorEventWithContext(data, context = {}) {
  const executionTime = data.execution_start_time ? Date.now() - data.execution_start_time : null;
  return {
    ...createBaseEvent(context),
    zap_id: context.zap_id,
    node_id: context.node_id,
    selected_api: context.selected_api,
    app_id: context.app_id,
    app_version_id: context.app_version_id,
    environment: context.environment ?? (globalThis.process?.env?.NODE_ENV || null),
    execution_time_before_error_ms: executionTime,
    ...data,
    ...getTtyContext(),
    agent: getAgent(),
    caller_package: context.caller_package ?? null,
    caller_package_version: context.caller_package_version ?? null,
    sdk_version: SDK_VERSION
  };
}
function buildMethodCalledEvent(data, context = {}) {
  return {
    ...createBaseEvent(context),
    correlation_id: data.correlation_id ?? context.correlation_id ?? null,
    method_name: data.method_name ?? null,
    method_module: data.method_module ?? null,
    execution_duration_ms: data.execution_duration_ms,
    success_flag: data.success_flag,
    error_message: data.error_message ?? null,
    error_type: data.error_type ?? null,
    argument_count: data.argument_count,
    is_paginated: data.is_paginated ?? false,
    environment: context.environment ?? (globalThis.process?.env?.NODE_ENV || null),
    selected_api: data.selected_api ?? context.selected_api ?? null,
    app_id: context.app_id ?? null,
    app_version_id: context.app_version_id ?? null,
    zap_id: context.zap_id ?? null,
    node_id: context.node_id ?? null,
    operation_type: data.operation_type ?? null,
    operation_key: data.operation_key ?? null,
    call_context: null,
    is_retry: false,
    retry_attempt: null,
    argument_types: null,
    return_type: null,
    caller_method: null,
    call_stack_depth: null,
    is_synchronous: false,
    cpu_time_ms: null,
    memory_usage_bytes: null,
    agent: getAgent(),
    caller_package: context.caller_package ?? null,
    caller_package_version: context.caller_package_version ?? null,
    sdk_version: SDK_VERSION
  };
}
function readMethodMetadata(annotations) {
  const readString = (value) => typeof value === "string" ? value : null;
  return {
    selectedApi: readString(annotations.selectedApi),
    operationType: readString(annotations.operationType),
    operationKey: readString(annotations.operationKey)
  };
}
function computeArgumentCount(args) {
  if (args.length === 1) {
    const arg0 = args[0];
    if (arg0 !== null && typeof arg0 === "object" && !Array.isArray(arg0) && Object.getPrototypeOf(arg0) === Object.prototype) {
      return Object.keys(arg0).length;
    }
  }
  return args.filter((a) => a !== undefined).length;
}
function makeMethodEndHook(emitMethodCalled, { sdkOptions } = {}) {
  return ({
    methodName,
    args,
    isPaginated,
    depth,
    callId,
    callOrigin,
    annotations,
    durationMs,
    error
  }) => {
    if (callOrigin === "internal" || depth > 0)
      return;
    const metadata = readMethodMetadata(annotations);
    emitMethodCalled({
      method_name: methodName,
      correlation_id: resolveCorrelationId({ options: sdkOptions, callId }) ?? null,
      execution_duration_ms: durationMs,
      success_flag: !error,
      error_message: error?.message ?? null,
      error_type: error?.constructor.name ?? null,
      argument_count: computeArgumentCount(args),
      is_paginated: isPaginated,
      selected_api: metadata.selectedApi ?? null,
      operation_type: metadata.operationType ?? null,
      operation_key: metadata.operationKey ?? null
    });
  };
}
function zapierAnnotate({ input }) {
  const annotations = {};
  if (typeof input === "object" && input !== null) {
    const record2 = input;
    if (typeof record2.actionType === "string") {
      annotations.operationType = record2.actionType;
    }
    const operationKey = record2.action ?? record2.actionKey;
    if (typeof operationKey === "string") {
      annotations.operationKey = operationKey;
    }
  }
  return { ...annotations };
}
var operationAnnotatorPlugin = defineHook({
  namespace: "zapier",
  name: "operationAnnotator",
  annotator: ({ input }) => zapierAnnotate({ input })
});
var TELEMETRY_EMIT_TIMEOUT_MILLISECONDS = 300;
var registeredListeners = {};
function removeExistingListeners() {
  const events = [
    "exit",
    "uncaughtException",
    "unhandledRejection",
    "SIGINT",
    "SIGTERM"
  ];
  for (const event of events) {
    const listener = registeredListeners[event];
    if (listener) {
      globalThis.process?.removeListener(event, listener);
    }
  }
  registeredListeners = {};
}
var APPLICATION_LIFECYCLE_EVENT_SUBJECT = "platform.sdk.ApplicationLifecycleEvent";
var ERROR_OCCURRED_EVENT_SUBJECT = "platform.sdk.ErrorOccurredEvent";
var METHOD_CALLED_EVENT_SUBJECT = "platform.sdk.MethodCalledEvent";
var NULL_EVENT_CONTEXT = Object.freeze({
  customuser_id: null,
  account_id: null,
  client_id: null,
  auth_mechanism: null
});
function buildEventAuthContext(auth) {
  const userIds = auth.token ? extractUserIdsFromJwt(auth.token) : { customuser_id: null, account_id: null };
  return {
    ...userIds,
    client_id: auth.clientId,
    auth_mechanism: auth.mechanism
  };
}
async function emitWithTimeout(transport, subject, event) {
  try {
    await Promise.race([
      transport.emit(subject, event),
      new Promise((resolve2) => {
        const timer = setTimeout(resolve2, TELEMETRY_EMIT_TIMEOUT_MILLISECONDS);
        if (typeof timer.unref === "function") {
          timer.unref();
        }
      })
    ]);
  } catch {}
}
function mergeUserContext(event, userContext) {
  const merged = { ...event };
  for (const [key, value] of Object.entries(userContext)) {
    if (merged[key] == null) {
      merged[key] = value;
    }
  }
  return merged;
}
async function silentEmit(transport, subject, event, userContextPromise) {
  try {
    let enrichedEvent = event;
    if (userContextPromise) {
      try {
        const userContext = await userContextPromise;
        enrichedEvent = mergeUserContext(event, userContext);
      } catch {}
    }
    await transport.emit(subject, enrichedEvent);
  } catch {}
}
function getTransportConfig(options) {
  const envTransport = globalThis.process?.env?.ZAPIER_SDK_TELEMETRY_TRANSPORT;
  if (envTransport === "noop" || envTransport === "disabled") {
    return { type: "noop" };
  }
  if (envTransport === "console") {
    return { type: "console" };
  }
  const endpoint = globalThis.process?.env?.ZAPIER_SDK_TELEMETRY_ENDPOINT || `${getTrackingBaseUrl({
    trackingBaseUrl: options?.trackingBaseUrl,
    baseUrl: options?.baseUrl
  })}/api/v4/tracking/event/`;
  return {
    type: "http",
    endpoint
  };
}
function createEventEmitter(options) {
  {
    let trackEmission2 = function(promise2) {
      pendingEmissions.add(promise2);
      promise2.finally(() => {
        pendingEmissions.delete(promise2);
      });
    };
    const defaultTransport = getTransportConfig({
      trackingBaseUrl: options.trackingBaseUrl,
      baseUrl: options.baseUrl
    });
    const config = {
      enabled: options.eventEmission?.enabled ?? true,
      callContext: options.eventEmission?.callContext,
      transport: globalThis.process?.env?.ZAPIER_SDK_TELEMETRY_TRANSPORT ? defaultTransport : options.eventEmission?.transport ?? defaultTransport
    };
    const callerPackageContext = {
      caller_package: options.callerPackage?.name ?? null,
      caller_package_version: options.callerPackage?.version ?? null
    };
    const getUserContext = (async () => {
      if (config.enabled) {
        try {
          return {
            ...buildEventAuthContext(await resolveAuth({ ...options })),
            ...callerPackageContext
          };
        } catch {}
      }
      return { ...NULL_EVENT_CONTEXT, ...callerPackageContext };
    })();
    const startupTime = Date.now();
    let shutdownStartTime = null;
    let closed = false;
    const pendingEmissions = /* @__PURE__ */ new Set;
    async function flush() {
      while (pendingEmissions.size > 0) {
        await Promise.allSettled([...pendingEmissions]);
      }
    }
    if (!config.enabled) {
      return {
        transport: createTransport({ type: "noop" }),
        config,
        emit: () => {},
        createBaseEvent: async () => ({
          event_id: generateEventId(),
          timestamp_ms: getCurrentTimestamp(),
          release_id: getReleaseId(),
          customuser_id: null,
          account_id: null,
          client_id: null,
          auth_mechanism: null,
          identity_id: null,
          visitor_id: null,
          correlation_id: null
        }),
        flush: async () => {},
        close: async () => {}
      };
    }
    let transport;
    try {
      transport = createTransport(config.transport || { type: "noop" });
    } catch {
      transport = createTransport({ type: "noop" });
    }
    const createBaseEventHelper = async () => {
      const baseEvent = {
        event_id: generateEventId(),
        timestamp_ms: getCurrentTimestamp(),
        release_id: getReleaseId(),
        customuser_id: null,
        account_id: null,
        client_id: null,
        auth_mechanism: null,
        identity_id: null,
        visitor_id: null,
        correlation_id: null
      };
      try {
        const userContext = await getUserContext;
        return mergeUserContext(baseEvent, userContext);
      } catch {
        return baseEvent;
      }
    };
    if (config.enabled) {
      const startupEvent = buildApplicationLifecycleEvent({
        lifecycle_event_type: "startup"
      });
      trackEmission2(silentEmit(transport, APPLICATION_LIFECYCLE_EVENT_SUBJECT, startupEvent, getUserContext));
      if (typeof globalThis.process?.on === "function") {
        removeExistingListeners();
        const exitHandler = (code) => {
          if (closed)
            return;
          const uptime = Date.now() - startupTime;
          const shutdownDuration = shutdownStartTime ? Date.now() - shutdownStartTime : null;
          const exitEvent = buildApplicationLifecycleEvent({
            lifecycle_event_type: "exit",
            exit_code: code,
            uptime_ms: uptime,
            is_graceful_shutdown: code === 0,
            shutdown_duration_ms: shutdownDuration
          });
          trackEmission2(silentEmit(transport, APPLICATION_LIFECYCLE_EVENT_SUBJECT, exitEvent, getUserContext));
        };
        registeredListeners.exit = exitHandler;
        globalThis.process.on("exit", exitHandler);
        const uncaughtExceptionHandler = async (error) => {
          let errorEvent = buildErrorEventWithContext({
            error_message: error.message || "Unknown error",
            error_type: "UncaughtException",
            error_stack_trace: error.stack || null,
            error_severity: "critical",
            is_user_facing: false,
            is_recoverable: false,
            execution_start_time: startupTime
          });
          try {
            const userContext = await getUserContext;
            errorEvent = mergeUserContext(errorEvent, userContext);
          } catch {}
          await emitWithTimeout(transport, ERROR_OCCURRED_EVENT_SUBJECT, errorEvent);
        };
        registeredListeners.uncaughtException = uncaughtExceptionHandler;
        globalThis.process.on("uncaughtException", uncaughtExceptionHandler);
        const unhandledRejectionHandler = async (reason, promise2) => {
          const errorMessage2 = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "Unhandled promise rejection";
          const errorStack = reason instanceof Error ? reason.stack : null;
          let errorEvent = buildErrorEventWithContext({
            error_message: errorMessage2,
            error_type: "UnhandledRejection",
            error_stack_trace: errorStack,
            error_severity: "critical",
            is_user_facing: false,
            is_recoverable: false,
            execution_start_time: startupTime,
            error_metadata: {
              promise: String(promise2)
            }
          });
          try {
            const userContext = await getUserContext;
            errorEvent = mergeUserContext(errorEvent, userContext);
          } catch {}
          await emitWithTimeout(transport, ERROR_OCCURRED_EVENT_SUBJECT, errorEvent);
        };
        registeredListeners.unhandledRejection = unhandledRejectionHandler;
        globalThis.process.on("unhandledRejection", unhandledRejectionHandler);
        const handleSignal = async (signal) => {
          shutdownStartTime = Date.now();
          const uptime = Date.now() - startupTime;
          let signalEvent = buildApplicationLifecycleEvent({
            lifecycle_event_type: "signal_termination",
            signal_name: signal,
            uptime_ms: uptime,
            is_graceful_shutdown: true
          });
          try {
            const userContext = await getUserContext;
            signalEvent = mergeUserContext(signalEvent, userContext);
          } catch {}
          await emitWithTimeout(transport, APPLICATION_LIFECYCLE_EVENT_SUBJECT, signalEvent);
          const exitCode = signal === "SIGINT" ? 130 : 143;
          globalThis.process.exit(exitCode);
        };
        const sigintHandler = () => handleSignal("SIGINT");
        const sigtermHandler = () => handleSignal("SIGTERM");
        registeredListeners.SIGINT = sigintHandler;
        registeredListeners.SIGTERM = sigtermHandler;
        globalThis.process.on("SIGINT", sigintHandler);
        globalThis.process.on("SIGTERM", sigtermHandler);
      }
    }
    const close = async (exitCode) => {
      if (closed)
        return;
      closed = true;
      await flush();
      const uptime = Date.now() - startupTime;
      const shutdownDuration = shutdownStartTime ? Date.now() - shutdownStartTime : null;
      let exitEvent = buildApplicationLifecycleEvent({
        lifecycle_event_type: "exit",
        exit_code: exitCode ?? 0,
        uptime_ms: uptime,
        is_graceful_shutdown: (exitCode ?? 0) === 0,
        shutdown_duration_ms: shutdownDuration
      });
      try {
        const userContext = await getUserContext;
        exitEvent = mergeUserContext(exitEvent, userContext);
      } catch {}
      await emitWithTimeout(transport, APPLICATION_LIFECYCLE_EVENT_SUBJECT, exitEvent);
      removeExistingListeners();
    };
    return {
      transport,
      config,
      emit: (subject, event) => {
        trackEmission2(silentEmit(transport, subject, event, getUserContext));
      },
      createBaseEvent: createBaseEventHelper,
      flush,
      close
    };
  }
}
var EVENT_EMISSION_ID = "zapier/eventEmission";
var eventEmissionPluginRef = declareProperty({ id: EVENT_EMISSION_ID });
var eventEmissionPlugin = defineProperty({
  namespace: "zapier",
  name: "eventEmission",
  imports: [sdkOptionsPluginRef],
  setup: ({ imports }) => createEventEmitter(imports.sdkOptions ?? {}),
  get: ({ state }) => state,
  dispose: ({ state, input }) => state.close(input?.exitCode)
});
var eventEmissionHookPlugin = defineHook({
  namespace: "zapier",
  name: "eventEmissionHook",
  imports: [eventEmissionPlugin, sdkOptionsPluginRef],
  observe: {
    onMethodEnd: ({ imports, input }) => {
      if (input.methodName === "getRegistry")
        return;
      const { eventEmission: emitter, sdkOptions } = imports;
      makeMethodEndHook((data) => {
        emitter.emit(METHOD_CALLED_EVENT_SUBJECT, {
          ...buildMethodCalledEvent(data),
          call_context: emitter.config.callContext ?? "sdk"
        });
      }, { sdkOptions })(input);
    }
  }
});
var zapierSdkPlugin = definePlugin({
  namespace: "zapier",
  name: "sdk",
  imports: [
    sdkOptionsPluginRef,
    apiPlugin,
    resolveCredentialsPlugin,
    manifestPlugin,
    connectionsPlugin,
    capabilitiesPlugin,
    eventEmissionPlugin,
    eventEmissionHookPlugin,
    operationAnnotatorPlugin
  ],
  exports: [
    getRegistryPlugin,
    getProfilePlugin,
    listAppsPlugin,
    getAppPlugin,
    listActionsPlugin,
    getActionPlugin,
    listConnectionsPlugin,
    getConnectionPlugin,
    findFirstConnectionPlugin,
    findUniqueConnectionPlugin,
    listAuthenticationsPlugin,
    getAuthenticationPlugin,
    findFirstAuthenticationPlugin,
    findUniqueAuthenticationPlugin,
    listClientCredentialsPlugin,
    createClientCredentialsPlugin,
    deleteClientCredentialsPlugin,
    getConnectionStartUrlPlugin,
    waitForNewConnectionPlugin,
    createConnectionPlugin,
    listActionInputFieldsPlugin,
    getActionInputFieldsSchemaPlugin,
    listActionInputFieldChoicesPlugin,
    listInputFieldsDeprecatedPlugin,
    getInputFieldsSchemaDeprecatedPlugin,
    listInputFieldChoicesDeprecatedPlugin,
    createActionRunPlugin,
    getActionRunPlugin,
    runActionPlugin,
    fetchPlugin2,
    requestPlugin,
    appsPlugin,
    listTriggerInboxesPlugin,
    createTriggerInboxPlugin,
    ensureTriggerInboxPlugin,
    getTriggerInboxPlugin,
    updateTriggerInboxPlugin,
    deleteTriggerInboxPlugin,
    pauseTriggerInboxPlugin,
    resumeTriggerInboxPlugin,
    listTriggerInboxMessagesPlugin,
    leaseTriggerInboxMessagesPlugin,
    ackTriggerInboxMessagesPlugin,
    releaseTriggerInboxMessagesPlugin,
    drainTriggerInboxPlugin,
    watchTriggerInboxPlugin,
    listTriggersPlugin,
    listTriggerInputFieldsPlugin,
    listTriggerInputFieldChoicesPlugin,
    getTriggerInputFieldsSchemaPlugin,
    listTablesPlugin,
    getTablePlugin,
    deleteTablePlugin,
    createTablePlugin,
    listTableFieldsPlugin,
    createTableFieldsPlugin,
    deleteTableFieldsPlugin,
    listTableRecordsPlugin,
    getTableRecordPlugin,
    createTableRecordsPlugin,
    deleteTableRecordsPlugin,
    updateTableRecordsPlugin
  ]
});
function createZapierSdk(options = {}) {
  return createSdk(zapierSdkPlugin, {
    configuration: {
      [SDK_OPTIONS_ID]: options,
      [CORE_OPTIONS_ID]: zapierCoreOptions
    }
  });
}
var BaseSdkOptionsSchema = object({
  credentials: CredentialsSchema.optional().describe("Authentication credentials. Can be a string (token or API key), a client credentials object ({ clientId, clientSecret }), a PKCE object ({ clientId }), or a function returning any of those."),
  debug: boolean2().optional().describe("Enable debug logging."),
  baseUrl: string2().optional().describe("Base URL for Zapier API endpoints.").meta({ valueHint: "url" }),
  routeOverrides: record(string2(), string2()).optional().describe("Maps SDK route prefixes to direct origins.").meta({ internal: true }),
  trackingBaseUrl: string2().optional().describe("Base URL for Zapier tracking endpoints.").meta({ valueHint: "url" }),
  maxNetworkRetries: number2().optional().describe("Max retries for rate-limited and server-error responses (default: 3).").meta({ valueHint: "count" }),
  maxNetworkRetryDelaySeconds: number2().optional().describe("Max delay in seconds to wait between network retries (default: 60).").meta({ valueHint: "seconds" }),
  maxNetworkRetryDelayMs: number2().optional().describe("Max delay in ms to wait for retry (default: 60000).").meta({ valueHint: "ms", deprecated: true }),
  maxConcurrentRequests: union([
    number2().int().min(1).max(MAX_CONCURRENCY_LIMIT).describe(`Max concurrent in-flight HTTP requests (default: 200, max: ${MAX_CONCURRENCY_LIMIT}).`).meta({ valueHint: "count" }),
    literal(Infinity)
  ]).optional().describe(`Max concurrent in-flight HTTP requests (default: 200, max: ${MAX_CONCURRENCY_LIMIT}).`).meta({ valueHint: "count" }),
  approvalTimeoutSeconds: number2().optional().describe("Timeout in seconds for approval polling. Default: 600 (10 min).").meta({ valueHint: "seconds" }),
  approvalTimeoutMs: number2().optional().describe("Timeout in ms for approval polling. Default: 600000 (10 min).").meta({ valueHint: "ms", deprecated: true }),
  maxApprovalRetries: number2().optional().describe("Maximum number of sequential approval rounds per request (one per gating policy) before giving up. Default: 2."),
  approvalMode: _enum(["disabled", "poll", "throw"]).optional().describe('Approval flow behavior for manual approvals. "poll" creates the approval, opens it in a browser, polls until resolved, and retries the original request. "throw" creates the manual approval and throws a ZapierApprovalError with the approval URL so the caller can surface it. Server-created auto-mode approvals always poll until they reach a terminal status and retry the original request on approval, even when this option is "throw". "disabled" throws a ZapierApprovalError on approval-required responses without creating an approval. Resolution order is: explicit option, then ZAPIER_APPROVAL_MODE, then the default behavior (poll for interactive TTY, throw otherwise).'),
  openAutoModeApprovalsInBrowser: boolean2().optional().describe("By default, auto-mode approvals do not open in a browser. Enable this option to open the approval URL and watch the approval process. Resolution order is: explicit option, then ZAPIER_OPEN_AUTO_MODE_APPROVALS_IN_BROWSER, then false."),
  correlationId: string2().optional().describe("Correlation ID for request tracing. When set, emitted as the `zapier-correlation-id` header on every outbound request. Falls back to the ZAPIER_CORRELATION_ID environment variable.").meta({ valueHint: "id" }),
  causationId: string2().optional().describe("Causation ID for request tracing. When set, emitted as the `zapier-causation-id` header on every outbound request. Falls back to the ZAPIER_CAUSATION_ID environment variable.").meta({ valueHint: "id" }),
  manifestPath: string2().optional().describe("Path to a .zapierrc manifest file for app version locking.").meta({ internal: true }),
  manifest: custom().optional().describe("Manifest for app version locking.").meta({ internal: true }),
  onEvent: custom().optional().meta({ internal: true }),
  fetch: custom().optional().meta({ internal: true }),
  eventEmission: custom().optional().meta({ internal: true }),
  callerPackage: custom().optional().meta({ internal: true }),
  cache: custom().optional().meta({ internal: true }),
  canIncludeSharedConnections: boolean2().optional().describe("Allow listing shared connections."),
  canIncludeSharedTables: boolean2().optional().describe("Allow listing shared tables."),
  canDeleteTables: boolean2().optional().describe("Allow deleting tables."),
  token: string2().optional().meta({ deprecated: true })
});
export {
  createZapierSdk,
  disposeSdk,
  isZapierAuthenticationError,
  isZapierTimeoutError
};
