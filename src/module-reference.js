import { Module } from './module.js';
import { ModuleRepo } from './module-repo.js';
import { ModuleError } from './module-error.js';
import { Schema, SchemaLocation } from '@versionzero/configurator';
import { toPascalCase } from '@versionzero/configurator/helpers';

/** @import {ModuleConstructable, ModuleOptions, ModuleReferenceOptions} from './types.js' */


/**
 * An instance of a `ModuleReference` managed by `ModuleManager`.
 *
 * Do not construct directly.
 */
export class ModuleReference {
  /**
   *
   * @param {string} name
   * @param {ModuleRepo} repo
   * @param {ModuleReferenceOptions} [options]
   * @internal
   */
  constructor(name, repo, options) {
    this.#name = toPascalCase(name);
    this.#repo = repo;
    this.#schema = new Schema()
      .meta('ModuleName', this.#name)
      .meta('defaultValueDescription', '')
      .default(() => {
        if (this.#providers.size === 1) {
          const [provider] = this.#providers.values();
          return provider.name;
        }
        return this.name;
      })
      .normalizer('$pascal-case')
      .normalizer((value, config, location, options) => {
        if (this.#moduleNameNormalizer) {
          return this.#moduleNameNormalizer(value, config, location, options);
        }
        return value;
      })
      .normalizer((value, config, location, options) => {
        if (value === undefined) {
          return undefined;
        }
        if (typeof value !== 'string') {

          const instanceModule = this.#repo.findInstanceModule(value);

          if (instanceModule) {
            return instanceModule.name;
          }

          /* todo
          let ctor = value.constructor;

          while (typeof ctor === 'function' && ctor !== 'Object') {

            let name = Module.getModuleName(ctor);

            if (name && this.#providers.has(name)) {
              return this.#providers.get(name)?
            }

            ctor = ctor.prototype;
          }
          */



          throw new ModuleError(`Invalid module name assignment for ${this.name} (not a string or known instance)`);
        }
        const name = toPascalCase(value);


        return name;
      })
      .transformer((name, config, location, options) => {

        if (this.#module) {
          if (this.#module.name !== toPascalCase(name)) {
            // won't redefine, but may treat this as a point assignment if compatible.
            if (this.#providers.size === 0) {
              const module = this.#repo.getModule(name);
              if (!module) {
                throw new ModuleError(`Unknown module ${name} locally assigned for ${this.#name}`);
              }
              return module.getInstance();
            }
            if (this.hasProvider(name)) {
              const module = this.getProvider(name);
              return module?.getInstance();
            }
            throw new ModuleError(`Invalid local module name assignment "${name}" for "${this.name}"`);
          }
        }
        else {
          if (this.#providers.size === 0) {
            this.#module = this.#repo.getModule(name);
            if (!this.#module) {
              throw new ModuleError(`Unknown module ${name} assigned for ${this.#name}`)
            }
          }
          else if (this.hasProvider(name)) {
            this.#module = this.getProvider(name);
          }
          else if (this.name === toPascalCase(name)) {
            for (const provider of this.#providers.values()) {
              if (provider.instance !== undefined) {
                this.#module = provider;
                break;
              }
            }
            if (!this.#module) {
              return undefined;
            }
          }
          else {
            throw new ModuleError(`${name} is not a provider for ${this.name}`);
          }
        }
        return this.#module?.getInstance();
      })
      .validator((instance, config, location, options) => {
        if (this.#module) {
          if (instance === this.#module.instance) {
            return instance;
          }
          if (instance instanceof this.#module.ModuleClass) {
            return instance;
          }

          const module = this.#repo.findInstanceModule(instance);

          if (module) {
            // check if clearly incompatible
            if (this.#providers.size !== 0 && !this.hasProvider(module.name)) {
              throw new ModuleError(`Instance is not associated with any known provider module`);
            }
          }
          else {
            throw new ModuleError(`Instance is not associated with any known module`);
          }
          // fall through
        }
        if (this.AbstractModuleClass) {
          if (instance instanceof this.AbstractModuleClass) {
            return instance;
          }
          throw new ModuleError(`Instance is not compatible with abstract reference class`);
        }
        // todo - does it correspond to a different compatible module?
        return instance;  // no info, hope for the best!
      })
      .serializer((instance, config, location, options) => {
        if (instance === undefined) {
          return undefined;
        }
        if (instance === this.#module?.instance) {
          return this.#module?.name;
        }
        const module = this.#repo.findInstanceModule(instance);
        if (module) {
          return module.name;
        }
        return undefined;
      })

    let providers = options?.providers;
    if (providers) {
      if (!Array.isArray(providers)) { providers = [providers]; }
      for (const provider of providers) {
        this.addProvider(provider);
      }
    }
    if (options?.AbstractModuleClass) {
      this.AbstractModuleClass = options.AbstractModuleClass;
    }

  }

  /** @type {ModuleRepo} */
  #repo;

  /** @type {string} */
  #name;

  /**
   * Reference name
   * @type {string}
   */
  get name() {
    return this.#name;
  }

  /** @type {ModuleConstructable|undefined} */
  AbstractModuleClass;

  /** @type {((value:any, config:any, location:SchemaLocation, options:any)=>any)|undefined} */
  #moduleNameNormalizer;

  get dynamicModuleName() {
    return this.#moduleNameNormalizer;
  }

  set dynamicModuleName(m) {
    if (typeof m === 'string') {
      this.#moduleNameNormalizer = () => m;
    }
    else if (typeof m === 'function') {
      this.#moduleNameNormalizer = m;
    }
//    else if (Array.isArray(m)) {
//      this.#moduleNameNormalizer =
//    }
    else {
      throw new ModuleError(`Unsupported value for dynamicModuleName`);
    }
  }

  get defaultModuleName() {
    const m = this.#schema.default;

    if (typeof m === 'string' || typeof m === 'function') {
      return m;
    }
    return undefined;
  }
  set defaultModuleName(m) {
    if (typeof m === 'string' || typeof m === 'function') {
      this.#schema.default(m);
    }
    throw new ModuleError(`Unsupported value for defaultModuleName`);
  }

  clear() {
    this.#module = undefined;
  }

  /** @type {Map<string,Module>} */
  #providers = new Map();

  /**
   * Associate a `Module` as a provider for this `ModuleReference`
   *
   * @param {Module} module
   * @returns {ModuleReference}
   */
  addProvider(module) {
    this.#providers.set(module.name, module);

    // re-sync legal values
    const vals = [...this.#providers.keys()];
    //this.#schema.metadata.valueDescription = vals.join('|')
    this.#schema.options.values = [...vals];
    this.#schema.options.allowUnknownValues = true;
    return this;
  }

  /**
   * Check if a particular module name corresponds to a known provider
   *
   * @param {string} name
   * @returns {boolean}
   */
  hasProvider(name) {
    return this.#providers.has(toPascalCase(name));
  }

  /**
   * Get the provider module with the specified name
   *
   * @param {string} name
   * @returns {Module|undefined}
   */
  getProvider(name) {
    return this.#providers.get(toPascalCase(name));
  }

  /** @type {Module|undefined} */
  #module;

  /**
   * Get the resolved `Module` associated with this reference
   *
   * @returns {Module|undefined}
   */
  get module() {
    return this.#module;
  }

  /**
   * Get the *existing* instance associated with the resolved module for this reference.
   *
   * @type {any}
   */
  get instance() {
    return this.#module?.instance;
  }

  /**
   * Get or construct the instance associated with the resolved module for this reference.
   * @returns {any}
   */
  getInstance() {
    return this.#module?.getInstance();
  }

  /** @type {Schema} */
  #schema

  get schema() {
    return this.#schema;
  }

}