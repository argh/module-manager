"use strict";
import { EventEmitter } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { Schema } from '@versionzero/configurator';

/** @import {ModuleManager} from './module-manager.js' */

/**
 * AppModule is a convenience "main" module that can be used to keep an app running until work is complete.
 *
 * Hooks signals and exceptions to ensure clean shutdown, as well as triggering reinitialization on SIGHUP.
 *
 * Use as-is to run until `ModuleManager` is signaled to stop, or subclass to provide your own implementation
 * of the main or tick handlers.
 */
export class AppModule extends EventEmitter
{
  static get moduleInfo() {
    return {
      name: 'app',
      schema: new Schema('object')
        .property('devMode', new Schema('boolean').meta('hidden', true))
        .property('tickRate', new Schema('number').default(30000).meta('hidden', true).meta('advanced', true))
        .property('logger', new Schema('Logger').lax().meta('internal', true))
        .property('moduleManager', new Schema('ModuleManager').required().meta('internal', true)),
      inject: true,
      isMain: true
    }
  }
  logger = new DummyLogger();
  tickRate = 30000;
  devMode = false;
  running = false;
  /** @type {ModuleManager|undefined} */
  moduleManager = undefined;

  constructor() {
    super({captureRejections: true});

    this.hooksEnabled = true;
  }

  /**
   * Lifecycle init hook
   *
   * @returns {Promise<void>}
   */
  async init() {
    // properties were injected, but let's check what the logger was set to...
    if (this.logger) {
      if (!this.logger.log
      || !this.logger.info
      || !this.logger.warn
      || !this.logger.error
      || !this.logger.fatal
      ) {
        throw new Error('AppModule logger must implement log, info, warn, error, and fatal methods');
      }
    }
  }

  /**
   * `AppModule` subclasses can override this method to get called every `tickRate` milliseconds.
   *
   * @returns {Promise<void>}
   * @abstract
   * @protected
   */
  async _tick() {
    //
  }

  /**
   * `AppModule` manages a periodic "tick" loop.
   *
   * If you subclass `AppModule` and override `_tick()`, you will get called every `tickRate` milliseconds.
   *
   * @returns {Promise<void>}
   */
  async start() {
    if (this.moduleManager === undefined) {
      throw new Error('AppModule not initialized');
    }
    const signal = this.moduleManager.abortController.signal;
    if (this.running || signal.aborted) {
      return;
    }
    this.running = true;
    // noinspection ES6MissingAwait
    (async () => {
      try {
        while (!signal.aborted) {
          await this._tick();
          await setTimeout(this.tickRate, null, {signal});
        }
      }
      catch (error) {
        if (error.name !== 'AbortError') {
          this.moduleManager?.fatal(error, 1);
        }
      }
    })();
  }

  /**
   * The default `main` implementation will simply wait until module manager is signaled.
   *
   * This behavior works well for `AppModule` subclasses that use the "tick" functionality.
   * Alternatively, subclasses can replace `main` with their own implementation.
   *
   * @returns {Promise<any>}
   */
  async main() {
    if (this._mainPromise) {
      return this._mainPromise;
    }
    const moduleManager = this.moduleManager;
    if (!moduleManager) {
      throw new Error('AppModule not initialized');
    }

    this._mainPromise = (/** @type {Promise<void>} */(
      new Promise(resolve => {
        const signal = moduleManager.abortController.signal;
        if (signal.aborted) {
          resolve();
        }
        else {
          signal.addEventListener('abort', () => resolve(), {once: true});
        }
      }))
      .finally(() => {
        delete this._mainPromise;
      }))
    return this._mainPromise;
  }

  /**
   * Lifecycle stop hook
   * @returns {Promise<void>}
   */
  async stop() {
    if (this.running) {
      this.running = false;

      const signal = this.moduleManager?.abortController.signal;

      if (!signal?.aborted) {
        this.moduleManager?.abortController.abort();
      }
    }
    if (this._mainPromise) {
      return this._mainPromise;
    }
  }

  /**
   * Lifecycle terminate hook.
   *
   * The "main" module is the last to terminate, so it can set the process exit code.
   * @param {number} [exitCode]
   * @param {Error} [error]
   * @returns {Promise<void>}
   */
  async terminate(exitCode = 0, error) {
    if (error) {
      this.logger.fatal({error}, 'Application terminated with error');
      process.exit(exitCode);
    }
    else {
      this.logger.info('Application terminated');
      process.exit(exitCode);
    }
  }

  _handleUncaughtException(error) {
    if (error && !(error instanceof Error)) {
      error = new Error(error.toString());
    }
    this.logger.fatal({error}, 'Uncaught exception');
    this.moduleManager?.fatal(1, error);
  }

  _handleUnhandledRejection(error, promise) {
    if (error && !(error instanceof Error)) {
      error = new Error(error.toString());
    }
    this.logger.fatal({error, promise}, 'Unhandled rejection');
    this.moduleManager?.fatal(1, error);
  }

  _handleExitSignal(signal) {
    this.logger.info(`[${signal}]`);
    this.moduleManager?.done(0);
  }
  _handleReloadSignal(signal) {
    this.logger.info(`[${signal}]`);

    this.moduleManager?.reload()
        .then(() => {
          this.logger.info('re-initialization succeeded');
        })
        .catch(error => {
          this.logger.fatal({error}, 're-initialization failed');
          this.moduleManager?.fatal(1, error);
        })
  }

  /**
   * Enable or disable hooking signals and exception handlers
   * @returns {boolean}
   */
  get hooksEnabled() {
    return Boolean(this._hooksEnabled);
  }

  set hooksEnabled(value) {
    if (value) {
      this.enableHooks();
    }
    else {
      this.disableHooks();
    }
  }

  /**
   * Disable signal/exception hooks
   */
  disableHooks() {
    if (!this._hooksEnabled) {
      return;
    }
    this._hooksEnabled = false;

    if (this._unhandledRejectionHandler) {
      process.removeListener('unhandledRejection', this._unhandledRejectionHandler);
    }
    delete this._unhandledRejectionHandler;

    if (this._uncaughtExceptionHandler) {
      process.removeListener('uncaughtException', this._uncaughtExceptionHandler);
    }
    delete this._uncaughtExceptionHandler;

    if (this._sigintHandler) {
      process.removeListener('SIGINT', this._sigintHandler);
    }
    delete this._sigintHandler;

    if (this._sigtermHandler) {
      process.removeListener('SIGTERM', this._sigtermHandler);
    }
    delete this._sigtermHandler;
    if (this._sigquitHandler) {
      process.removeListener('SIGQUIT', this._sigquitHandler);
    }
    delete this._sigquitHandler;
    if (this._sighupHandler) {
      process.removeListener('SIGHUP', this._sighupHandler);
    }
    delete this._sighupHandler;

  }

  /**
   * Enable signal/exception hooks
   */
  enableHooks() {
    if (this._hooksEnabled) {
      return;
    }
    this._hooksEnabled = true;

    this._uncaughtExceptionHandler = this._handleUncaughtException.bind(this);
    process.on('uncaughtException', this._uncaughtExceptionHandler);

    this._unhandledRejectionHandler = this._handleUnhandledRejection.bind(this);
    process.on('unhandledRejection', this._unhandledRejectionHandler);

    this._sigintHandler = this._handleExitSignal.bind(this);
    process.on('SIGINT', this._sigintHandler);

    this._sigtermHandler = this._handleExitSignal.bind(this);
    process.on('SIGTERM', this._sigtermHandler);

    this._sigquitHandler = this._handleExitSignal.bind(this);
    process.on('SIGQUIT', this._sigquitHandler);

    this._sighupHandler = this._handleReloadSignal.bind(this);
    process.on('SIGHUP', this._sighupHandler);
  }
}

class DummyLogger {
  log(...args) {
    console.log(...args);
  }
  info(...args) {
    console.log(...args);
  }
  warn(...args) {
    console.warn('warning:', ...args);
  }
  error(...args) {
    console.error('error:', ...args);
  }
  fatal(...args) {
    console.error('fatal:', ...args);
  }
}

