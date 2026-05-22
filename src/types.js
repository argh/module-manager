import { Schema } from '@versionzero/configurator';
import { Module } from './module.js';

// todo - consider restoring `jsdoc/reject-function-type` and replacing bare `Function`
// below with the more specific:
//   (new (...args: any[]) => any) & {name: string, prototype: any}
// Bare `Function` is currently used because the module manager introspects `.name`,
// `.prototype`, etc. on registered classes, and the narrow constructor signature
// `(new () => any)` only models `prototype: any`.

/**
 * @typedef {(new () => any)} ModuleConstructor
 */

/**
 * @typedef {{[key:string]:any}} ModuleMeta
 */

/**
 * @typedef {string|Function|{ModuleClass:Function, options:object}} ModuleDefinition
 */


/**
 * @typedef ModuleStaticSettings
 * @property {ModuleOptions} [moduleInfo]
 */

/**
 * @typedef {Function & ModuleConstructor & ModuleStaticSettings} ModuleConstructable
 */


/**
 * @typedef ModuleSelection
 * @property {string} selector
 * @property {string} selection
 * @property {ModuleConstructable|string} [module]
 */


/**
 * @typedef ModuleOptions
 * @property {string} [name] - Name of the module (will derive from ModuleClass if not set)
 * @property {ModuleConstructable} [ModuleClass] - class or factory function with static metadata
 * @property {object} [instance] - Resolved singleton instance associated with the module
 * @property {Schema | object | string} [schema] - Configuration schema
 * @property {Schema} [parentSchema] - Where to attach the configuration schema
 * @property {any} [condition] - A schema value processor spec to override the instantiation condition check
 * @property {boolean} [inject] - True if this module requests configuration injection.
 * @property {boolean} [reload] - True if this module supports hot reloading of configuration.
 * @property {boolean} [managed] - True if the module manager created the module instance (false if pre-instantiated)
 * @property {boolean} [isMain] - True if this module is the main module
 * @property {[ModuleDefinition]} [definitions] - Array of referenced modules (typically internal dependencies) to register
 * @property {[ModuleSelection]} [selections] - Array of module selections to register  fixme
 * @property {"full"|"module"} [initConfig] - Set to "full" to pass the complete configuration to lifecycle methods.  The default is "module" to only pass the module-specific portion.
 * @property {string} [provides] - Service that this module provides; a resolver module will be created to find a matching provider - todo support multiple
 * @property {boolean} [lifecycle] - True if the module manager should call lifecycle methods on the instance.*
 * @property {string} [lifecycleInit] - Lifecycle method name override (defaults to "init")
 * @property {string} [lifecycleStart] - Lifecycle method name override (defaults to "start")
 * @property {string} [lifecycleMain] - etc...
 * @property {string} [lifecycleStop]
 * @property {string} [lifecycleTerminate]
 */

/**
 * @typedef {object} ModuleReferenceOptions
 * @property {Module[]} [providers[]]
 * @property {ModuleConstructable} [AbstractModuleClass]
 */


export {};