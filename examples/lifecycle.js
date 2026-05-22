import { ModuleManager, AppModule, Configurator } from '@versionzero/module-manager';
import http from 'http';
import { URL } from 'url';
import { writeFile } from 'node:fs/promises';

// Lifecycle Example
//
// This example demonstrates how the lifecycle methods of modules are called by ModuleManager.run().
//
// Some deliberately long-running operations are simulated by sleeping.
//
// ModuleManager creates an AbortController at the beginning of the "start" lifecycle, and passes
// this to the start() methods of each module.  This can be used both to monitor for the abort signal
// that will be triggered when the application is stopping (to terminate long-running operations),
// or it can be used by a module to signal back to ModuleManager that the application should exit.
//
// Alternatively, modules can simply be passive, and set up their internal AbortController that is
// signaled by their own "stop" method.
//
// Both approaches are demonstrated below.


// A convenience function for a cancelable sleep.
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();

    const t = setTimeout(() => {
      resolve();
      signal.removeEventListener('abort', c)
    }, ms);
    const c = () => {
      reject(signal.reason);
      clearTimeout(t);
    }
    signal.addEventListener('abort', c);
  })
}

/**
 * ExampleServer - a ping server
 *   routes:
 *     /ping  - snooze, then return a configurable message
 *     /abort - signal that the application should shut down
 *   note that although the server knows to shut down via the route handler,
 *   it waits for the application to call stop() before it actually shuts down.
 *   Note that we're using the data-driven approach to building the module schema,
 *   which doesn't require importing the schema class, but does require some care to
 *   ensure the proper "shape"
 */
class ExampleServer
{
  static moduleInfo = {
    name: 'server',
    schema: {
      properties: {
        port: { base: 'number', options: {default: 9000, inherit: true}, metadata: {description: 'port to listen on'}},
        snooze: { base: 'number', options: {default: 5000}, metadata: {description: 'time to snooze before responding to a ping', advanced: true}},
        message: { base: 'string', options: {default: 'pong'}, metadata: {description: 'message to send in response to a ping'}},
        moduleManager: { base: 'ModuleManager', options: {required: true}, metadata:{internal: true}}
      }
    },
    inject: true,
    reload: true
  }

  constructor() {
    // To ensure your code can be used even without ModuleManager, it's a good practice to
    // declare reasonable defaults for your module's properties.

    this._port = 9900;
    this.snooze = 5000;
    this.message = 'pong';
    this.active = false;

    /** @type {http.Server} */
    this.server = null;
  }

  set port(p) {
    this._port = p;
  }
  get port() {
    return this._port;
  }

  /**
   * init - server lifecycle method - will initialize the server
   *
   * This module supports hot reloading.  Most properties can be updated dynamically,
   * but if the port changes, we need to restart the server.
   *
   * @param {object} config
   * @returns {Promise<void>}
   */
  async init(config) {
    console.log('server: initializing with ', config);
    // ("inject" is true, so the configurable fields have already been set.)

    if (this.server && this.active && this._abortController) {
      // we only need to restart the server if the port changed, everything else is dynamic

      if (this.port !== this.server.address().port) {
        console.log(`server: restarting on port ${this.port}`);
        // re-initializing...
        await this.stop();
        await this.start(this._abortController);
      }
    }
  }

  /**
   * start - server lifecycle method - will start the server
   * - responds to /ping with a (delayed) message,
   * - signals the passed abortController on /abort
   *
   * @param {AbortController} abortController - abort controller for the application
   */
  async start(abortController) {
    this.abortController = new AbortController();
    this.server = http.createServer(async (req, res) => {
      const reply = (statusCode, statusMessage) => { res.status = statusCode; res.statusMessage = statusMessage; res.end(res.statusMessage); }
      const url = new URL(req.url, `http://localhost:${this.port}`);
      console.log(`server received request: ${req.method} ${url.pathname} from ${req.socket.remoteAddress}`);

      if (!this.active) {
        // we're either still starting up, or shutting down and haven't stopped yet
        reply(503, 'server inactive');
        return;
      }

      res.on('finish', () => {
        console.log(`server sending reply: ${res.statusCode} ${res.statusMessage}`);
      })

      if (url.pathname === '/ping') {
        try {
          const combinedSignal = AbortSignal.any([abortController.signal, this.abortController.signal]);
          await sleep(this.snooze, combinedSignal);
          reply(200, this.message);
        }
        catch (error) {
          if (error.name === 'AbortError') {
            reply(503, 'ping aborted');
          }
          else {
            throw error;
          }
        }
      }
      else if (url.pathname === '/abort') {
        // signal ModuleManager to stop the application
        abortController.abort();
        this.active = false;
        reply(200, 'aborted');
      }
      else if (url.pathname === '/fatal') {
        this.moduleManager.fatal(new Error('fatal error'));
        reply(500, 'fatal error');
      }
      else {
        reply(404, 'not found');
      }
    });

    // Handle client disconnections during ping snooze
    this.server.on('connection', (socket) => {
      socket.on('close', () => {
        if (this.active) {
          console.warn('server: client disconnected during request');
        }
      });
    });

    await new Promise((resolve, reject) => {
      this.server.listen(this.port, '0.0.0.0', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    this.active = true;
    this._abortController = abortController;
    console.log(`server started on port ${this.port}`);
  }

  /**
   * stop - server lifecycle method - will stop the server
   *
   * @returns {Promise<void>}
   */
  async stop() {
    console.log('server: stopping...');
    this.active = false;
    this.abortController.abort();
    if (this.server) {
      await new Promise(resolve => {
        this.server.close(() => {
          resolve()
        });
        this.server.closeIdleConnections();
      });
      console.log('server: stopped');
    }
  }

  /**
   * terminate - server lifecycle method
   * (included just to log the lifecycle sequence)
   * @returns {Promise<void>}
   */
  async terminate() {
    this.server = null;
    console.log('server terminated');
  }
}

/**
 * ExampleClient - a ping client
 *
 */
class ExampleClient
{
  static moduleInfo = {
    name: 'client',
    schema: {
      properties: {
        host: { base: 'string', options: { default: 'localhost' }, metadata: { description: 'ping host'} },
        port: { base: 'number', options: { default: 9900, inherit: true }, metadata: { description: 'port to listen on'} },
        timeout: { base: 'number', options: { default: 5100 }, metadata: { description: 'max time to wait for a ping response', advanced: true} },
        count: { base: 'number', options: { default: 3 }, metadata: { description: 'number of pings to send before aborting'} },
        wait: { base: 'number', options: { default: 1000 }, metadata: { description: 'time to wait between pings', advanced: true} }
      }
    },
    inject: true,
    reload: true    // hot reloading is enabled, as all configurables can be set dynamically at any time
  }
  constructor() {
    // To ensure your code can be used even without ModuleManager, it's a good practice to
    // declare reasonable defaults for your module's properties.  To simplify the example,
    // I'm not doing that.  Don't do what I do.
  }

  /**
   * init - client lifecycle method
   * We have "inject" set to true, so the configurable fields have already been set.
   * (Including the method just to log the lifecycle sequence.)
   *
   * @param {object} config
   * @returns {Promise<void>}
   */
  async init(config) {
    console.log('client: initializing with ', config);
  }

  /**
   * ping the server
   * @param {AbortSignal} signal
   */
  async ping(signal) {
    const start = Date.now();
    console.log('client: sending ping...');
    try {
      const response = await fetch(`http://${this.host}:${this.port}/ping`, {keepalive: false, signal});
      const elapsed = Date.now() - start;
      const text = await response.text();

      if (response.ok) {
        console.log(`client: ping response: ${text} (${elapsed}ms)`);
      }
      else {
        console.error(`client: ping error: ${response.status} ${text} (${elapsed}ms)`);
      }
    }
    catch (error) {
      const elapsed = Date.now() - start;

      if (error.name === 'AbortError') {
        console.log(`client: ping aborted after ${elapsed}ms`);
      }
      else {
        console.error(`client: ping error: ${error.message} (${elapsed}ms)`);
      }
    }
  }

  /**
   * request that the server (and application) aborts
   */
  async abort() {
    const response = await fetch(`http://${this.host}:${this.port}/abort`);

    if (response.ok) {
      console.log(`client: abort response: ${response.status} ${await response.text()}`);
    }
    else {
      console.error(`client: abort error: ${response.status} ${await response.text()}`);
    }
  }

  /**
   * start - client lifecycle method
   * @returns {Promise<void>}
   */
  async start() {
    this.running = true;

    console.log(`client start: will ping ${this.host}:${this.port} every ${this.wait} milliseconds`);

    // Just to be pedantic, we'll create a promise that only fulfills once the ping loop is done.
    // This way we have "stop" wait until the client has completed its work.
    this.pingPromise = new Promise(resolve => {
      // Start ping loop
      this.pingLoop(resolve);
    })
  }

  async pingLoop(done) {

    let counter = 0;
    while (this.running) {
      this.abortController = new AbortController();

      // Wait before pinging...
      try {
        await sleep(this.wait, this.abortController.signal);
      }
      catch (_) {
        // if we're here, we're done.
        break;
      }

      const timeoutId = setTimeout(() => { this.abortController?.abort() }, this.timeout);
      await this.ping(this.abortController.signal);
      clearTimeout(timeoutId);

      if (++counter >= this.count) {
        console.log(`client: ${counter} pings completed, sending abort...`);
        await this.abort()
        // bravely will continue to loop until externally stopped!
        // flow:
        // 1. after 3 pings, we request /abort
        // 2. server route handler signals ModuleManager abortController
        // 3. ModuleManager stops waiting on "main" (but "main" also is signaled and exits).
        // 4. ModuleManager calls stop()
        // 5. client signals private abortController to cancel any current ping (unlikely) or internal sleep
        // 6. ping loop exits
        //
      }
    }
    done();
  }

  /**
   * stop lifecycle method - will stop the client
   *
   * @returns {Promise<void>}
   */
  async stop() {
    if (this.running) {
      this.running = false;
      this.abortController.abort();
    }
    await this.pingPromise;
    console.log('client stopped');
  }

  async terminate() {
    this.running = false;
    this.abortController = null;
    console.log('client terminated');
  }
}

/**
 * the app module
 *
 * Note that we set the port on the top-level, and inherit it into the client/server just so we
 * can set it exactly once.
 *
 * Because we've requested the client and server configuration data be relative, we need to ensure
 * the field holding the instantiated class doesn't collide with the properties holding the initialized
 * configurables for those classes (which uses the module name).  Thus, our _client and _server fields
 * are prefixed with an underscore.
 *
 * Finally, we're using the optional "AppModule" as a base class, which provides several convenient
 * capabilities:
 * - configured as a main module
 * - hooking signals for graceful shutdown and dynamic reload
 * - default start() and main() methods that periodically call a "_tick()" method
 * - handles process exiting
 */
class ExampleApp extends AppModule {
  static moduleInfo = {
    name: 'example',
    schema: {
      properties: {
        port: {base: 'number', options: {default: 9900}, metadata: {description: 'port for the client and server'}},
        _server: {base: 'Server', options: {required: true}, metadata: {internal: true}},  // hide from --help since they're internal
        _client: {base: 'Client', options: {required: true}, metadata: {internal: true}},
        moduleManager: {base: 'ModuleManager', options: {required: true}, metadata: {internal: true}}
      }
    },
    references: [
      {ModuleClass: ExampleClient, relative: true},
      {ModuleClass: ExampleServer, relative: true}
    ],
    inject: true,
    reload: true
  }

  async init(config) {
    console.log('app: initializing with ', config);
  }

  async _tick() {
    console.log(`app health monitor: server.active=${this._server.active}, client.running=${this._client.running}`);
  }
}

// Write a simple configuration file to allow experimentation with hot reloading.
// Try editing the port in this file, and then signaling the process with SIGHUP.

await writeFile('./examples/lifecycle-config.json', JSON.stringify({example: { port: 9800 }}))

const configurator = new Configurator({configEnabled: true})

await new ModuleManager({configurator})
  .register(ExampleApp)
  .run({
    defaults: { example: { tickRate: 10000 }},
    argv: [ '--server-message', 'hello', '--config', './examples/lifecycle-config.json' ]
  })