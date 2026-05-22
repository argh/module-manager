import { setTimeout } from 'node:timers/promises';
import { ModuleManager, Schema } from '@versionzero/module-manager';

// More complicated Hello World Example
//
// This is almost exactly the same as the "hello-world-advanced" example (read that one first),
// but this example demonstrates user-resolved module references instead of relying on the built-in
// "provider"-based system.  To make that clear, we'll use the word "Style" in this example.

/** Abstract base class for demonstrating module inheritance */
class AbstractGreetingStyle {
  // Define common configurables of our greeting style modules
  static moduleSchema = new Schema().property('capitalize', Schema.inherit())
  // note that we are *not* advertising a "provides"

  /** @type {boolean} - a simple flag to demonstrate injectable configuration */
  capitalize = false;

  /**
   * getGreeting - the public access method that delegates to the per-implementation _greeting getter
   * @returns {string}
   */
  getGreeting() {
    if (!this._running) {
      throw new Error('not running');
    }
    return this.capitalize ? this._greeting.toUpperCase() : this._greeting;
  }

  /** @abstract */
  get _greeting() { throw new Error('not implemented'); }

  /** @type {boolean} - flag set to demonstrate module lifecycle */
  _running = false;
  async start() {
    this._running = true;
  }

  async stop() {
    this._running = false;
  }
}

class FormalGreetingStyle extends AbstractGreetingStyle {
  static moduleName = 'formal-greeting';
  get _greeting() { return 'hello'; }
}

class InformalGreetingStyle extends AbstractGreetingStyle {
  static moduleName = 'informal-greeting';
  get _greeting() { return 'hi'; }
}

class Greeter {
  static moduleSchema = new Schema()
    // we want a GreetingStyle injected, so we use a reference schema that will be defined below
    .property('style', new Schema('GreetingStyle')
      .required()
      .meta('valueDescription', 'formal-greeting|informal-greeting')
      .meta('advanced')  // de-emphasize this verbose approach in the command line help
      .meta('description', 'style of greeting')
      .validator((value, config, location, options) => {
        if (value instanceof AbstractGreetingStyle) {
          return value;
        }
        throw new Error(`not a GreetingStyle`);
      })
    )
    .property('capitalize', new Schema('boolean').default(false).required(false).meta('description', 'flag to request the greeting be capitalized'))
    .property('initDelay', new Schema('number').default(1).validator('$positive').required().meta('advanced', true))

  // We could define these modules at the top level, but that would make them feel "global" (e.g. top level names
  // in the command line and environment variables), whereas they are semantically "private" to the `Greeter`.
  //static moduleDefinitions = [FormalGreetingStyle, InformalGreetingStyle];

  // So instead, we'll define them as `relative`:
  static moduleDefinitions = [
    // The `relative` option means these module *configurations* will be injected inside the containing Greeter
    // module instance as camelCase properties (e.g. .formalGreeting).  It is important to understand that this
    // is *not* the instance.  To get the instance injected, you must define a property with a module reference
    // schema type (e.g. `FormalGreeting` for a concrete module reference, or `GreetingStyle` that we define
    // below.  If you use `relative`, be careful to avoid naming conflicts!
    { ModuleClass: FormalGreetingStyle, relative: true },
    { ModuleClass: InformalGreetingStyle, relative: true }
  ];

  /** @type {boolean} - configurable setting for capitalization */
  capitalize = false;

  /** @type {AbstractGreetingStyle} - configurable provider */
  style;

  /** @type {number} - configurable async fake work delay in milliseconds */
  initDelay = 1000;

  /**
   * @typedef GreeterConfig
   * @property {AbstractGreetingStyle} [style] - configurable provider
   * @property {number} [initDelay] - fake some work, configurable delay in milliseconds
   * @property {boolean} [capitalize] - capitalization setting
   */

  /**
   * Asynchronous module initialization.  Note that the existence of this optional method
   * disables implicit dependency injection for this module (can re-enable with "inject" module setting).
   * @param {GreeterConfig} config
   * @returns {Promise<void>}
   */
  async init(config) {
    this.initDelay = config.initDelay;
    this.style = config.style;
    this.capitalize = config.capitalize;

    await setTimeout(this.initDelay);  // pretend to do work
  }

  greet(recipient) {
    const greeting = this.style.getGreeting();  // greeting capitalization inherits ours
    console.log(`${greeting} ${this.capitalize? recipient.toUpperCase() : recipient}`);
  }
}

class ComplicatedWelcomeApp {
  static moduleInfo = {
    name: 'welcome',
    schema: new Schema()
      .property('recipient', new Schema('string').default('world').meta('description', 'who to greet'))
      .property('greeter', new Schema('Greeter').required().meta('internal', true))
      .property('informal', new Schema('boolean').default(false).meta('description', 'shorthand flag to request informal greeting'))
  }
  /** @type {string} - configurable recipient, module default or other configured value will get injected */
  recipient = 'everyone';
  /** @type {Greeter} - configurable greeter, there is no default, must provide a value via configuration */
  greeter;

  /**
   * Initialization lifecycle method.  Note that the existence of this optional method
   * disables implicit dependency injection for this module (can re-enable with "inject" module setting).
   *
   * In this case, we're explicitly handling dependency injection because we don't have a class
   * property for the "informal" flag (it's a config-only convenience property).
   *
   * @param {object} config
   * @returns {Promise<void>}
   */
  async init(config) {
    this.greeter = config.greeter;
    this.recipient = config.recipient;
  }
  /**
   * Main entry point.
   *
   * The existence of the (optional) "main" method is an implicit way to enable the "isMain" module setting,
   * which marks a module as the entry point encapsulating the top level application logic.
   *
   * The module manager choreographs execution by first populating a configuration that resolves any referenced
   * module dependencies, and then running opt-in lifecycle methods on instantiated modules in phases:
   *
   *   (configure + instantiate) -> initialize -> start -> [main] -> stop -> terminate -> (process exits)
   */
  async main() {
    this.greeter.greet(this.recipient);
  }
}

const context = (process.env.MODULE_MANAGER_TEST === 'true')?
  {
    // try setting the lifecycle timeout close to the init delay to fake occasional timeout errors
    // defaults: {greeter: {initDelay: 2000}, moduleManager: {lifecycleTimeoutMillis: 2001}},
    env: {WELCOME_RECIPIENT: 'peeps'},
    //argv: [ '--help', 'advanced' ]
    //argv: [ '--informal=false' ]
    //argv: [ '--greeter-style', 'informal-greeting', '--gc'],
    argv: ['-ir', 'zev!!', '--gc']
  }
  : {}


try {
  await new ModuleManager()
    .register(Greeter)
    .register(ComplicatedWelcomeApp)
    // Here we explicitly create a module reference, which creates a named schema that returns a singleton module instance.
    .reference('GreetingStyle',
      {
        // Any defined "dynamicModuleName" option is invoked during the reference schema normalization pipeline.
        dynamicModuleName: (value, config, location, _options) => {
          // This reference is unusual in that it allows two different approaches to resolution:
          // 1. an explicitly set value (e.g. --greeter-style informal-greeting); we marked this as the "advanced" approach
          // 2. checking a separate convenience flag (--informal)

          const m = location.schema.metadata['ModuleName'];

          if (m && m !== value) {
            // The default value is its own name, so if it's anything else, then there has been an assignment that
            // we need to honor, so we will just return it.
            return value;
          }
          // No explicit assignment, so we'll check if the separate "informal" flag has an assignment.

          if (config?.welcome?.informal === true) {
            return 'informal-greeting'; // gets normalized to InformalGreeting
          }
          else if (config?.welcome?.informal === false) {
            return 'FormalGreeting';    // or use regular normalized form
          }
          else {
            return undefined;  // can't resolve yet (will retry until configuration stabilizes)
          }
        }})
    .run(context)
  process.exit(0);
}
catch (error) {
  let message = error.message;
  if (error.cause?.message) {
    message += ` (${error.cause.message})`;
  }
  console.error(`${error.name}: ${message}`);
  console.error('Run with --help for usage information.')

  process.exit(1);
}
