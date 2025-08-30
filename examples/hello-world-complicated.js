import { setTimeout } from 'node:timers/promises';
import { ModuleManager } from '../src/module-manager.js';
import { Configurator, ConfiguratorError } from '@versionzero/configurator';

// More complicated Hello World Example
//
// This is almost exactly the same as the "hello-world-advanced" example (read that one first),
// but this one but demonstrates user-provided module resolution instead of relying on the built-in
// "Provider Resolver".  To make that clear, we'll use the word "Style" in this example.

/** Abstract base class for demonstrating module inheritance */
class GreetingStyle {
  static moduleInfo = {
    configurables: [ {field: 'capitalize', type: 'boolean', inherit: true} ],
    inject: true // adding an explicit request for injection because we're adding an init() that disables
    // note that "provides" has been removed here, as we're going to handle it ourselves..
  }
  /** @type {boolean} - a simple flag to demonstrate injectable configuration */
  capitalize = false;

  /** getGreeting - the public access method that delegates to the per-implementation _greeting getter
   * @returns {string}
   */
  getGreeting() {
    if (!this._running) {
      throw new Error('not running');
    }
    return this.capitalize ? this._greeting.toUpperCase() : this._greeting;
  }

  /** @abstract - override in custom GreetingProviders */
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

class FormalGreetingStyle extends GreetingStyle {
  static moduleName = 'formal-greeting';
  get _greeting() { return 'hello'; }
}

class InformalGreetingStyle extends GreetingStyle {
  static moduleName = 'informal-greeting';
  get _greeting() { return 'hi'; }
}

class Greeter {
  static moduleConfigurables = [
    {field: 'style', type: 'GreetingStyle', required: true, description: 'style of greeting', valueDescription: 'formal-greeting|informal-greeting',
      validator: value => {
      if (value instanceof GreetingStyle) {
        return value;
      }
      else {
        throw new Error(`not a GreetingStyle`)
      }
      }},
    {field: 'capitalize', type: 'boolean', default: false, required: false, description: 'flag to request the greeting be capitalized'},
    {field: 'initDelay', type: 'number', default: 1, validator: '$positive', required: true, advanced: true}
  ]
  static moduleReferences = [FormalGreetingStyle, InformalGreetingStyle];

  /** @type {GreetingStyle} - configurable provider */
  style;

  /** @type {number} - configurable async fake work delay in milliseconds */
  initDelay = 1000;

  /**
   * @typedef GreeterConfig
   * @property {GreetingStyle} [style] - configurable provider
   * @property {number} [initDelay] - fake some work, configurable delay in milliseconds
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

    await setTimeout(this.initDelay);  // pretend to do work
  }

  greet(recipient) {
    const greeting = this.style.getGreeting();
    console.log(`${greeting} ${recipient}`);
  }
}

class ComplicatedWelcomeApp {
  static moduleInfo = {
    name: 'welcome',
    configurables: [
      {field: 'recipient', default: 'world', description: 'who to greet'},
      {field: 'greeter', type: 'Greeter', required: true, internal: true},
      {field: 'informal', type: 'boolean', default: false, description: 'shorthand flag to request informal greeting'}
    ]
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
   * @param config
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

try {
  await new ModuleManager({configurator: new Configurator({dumpEnabled: true})})
    .register(Greeter)
    .register(ComplicatedWelcomeApp)
    .defineResolverType('GreetingStyle', (value, config, type) => {
      // Note that resolvers get the global config, not the per-module view

      // This (unusual) resolver handles two different approaches to resolution;
      // 1. an explicitly set value (e.g. --ggp informal-greeting)
      // 2. checking a separate convenience flag (--informal)
      // You'd usually pick one strategy, or at least just emphasize one approach and mark the
      // other field as "hidden" or "advanced" to avoid confusion.

      if (value !== type.typeName) {
        // The default value is its own type name, so if it's anything else, then there has been an assignment.
        // We can return a string (which will itself be resolved) or a module instance (which will be used directly).
        return value;
      }

      if (config.welcome?.informal === true) {
        return 'informal-greeting';
      }
      else if (config.welcome?.informal === false) {
        return 'formal-greeting';
      }
      else {
        return undefined;  // can't resolve yet (will retry until configuration stabilizes)
      }

    })
    .run(
      {
        // try setting the lifecycle timeout close to the init delay to fake occasional timeout errors
        // defaults: {greeter: {initDelay: 2000}, moduleManager: {lifecycleTimeoutMillis: 2001}},
        env: {WELCOME_RECIPIENT: 'peeps'},
        //argv: [ '--help', 'advanced' ]
        //argv: [ '--informal=false' ]
        argv: [ '--greeter-style', 'informal-greeting', '--gc']
      }
    )
  process.exit(0);
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  if (error instanceof ConfiguratorError) {
    console.error('Run with --help for usage information.')
  }
  process.exit(1);
}
