import { ModuleManager } from '../src/module-manager.js';
import { Configurator } from '@versionzero/configurator';

// ASCII Turtle Graphics
//
// This is a demo of combining modules with custom type resolvers to handle
// arrays of complex objects as configuration data.
//
// ModuleManager focuses on the core singletons that make up your application,
// but there are still often data structures that need to be populated with
// non-singleton instances.
//
// For these cases, we'll leverage Configurator's type resolvers to call
// a class factory that creates each instance on-demand from the configuration
// data.
//
// (Parsing lists of arbitrary objects via the command line or environment
// variables introduces more confusion than it is worth, so we'll stick with
// config files.)
//


// Base command interface
class TurtleCommand {
  constructor(type) {
    this.type = type;
  }
  execute(turtle) {
    throw new Error('execute method must be implemented');
  }
}

// Command implementations
class PenDownCommand extends TurtleCommand {
  constructor(config) {
    super('penDown');
    this.char = config.char || '*';
  }

  execute(turtle) {
    turtle.penDown = true;
    turtle.currentChar = this.char;
    turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);

    console.log(`🐢 Pen down with character '${this.char}'`);
  }
}

class PenUpCommand extends TurtleCommand {
  constructor(config) {
    super('penUp');
  }
  execute(turtle) {
    turtle.penDown = false;
    console.log('🐢 Pen up');
  }
}

class MoveCommand extends TurtleCommand {
  constructor(config) {
    super('move');
    this.steps = config.steps || 1;
  }

  execute(turtle) {
    const startX = turtle.x;
    const startY = turtle.y;

    if (turtle.penDown) {
      turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
    }

    for (let i = 0; i < this.steps; i++) {
      // Move based on direction
      switch (turtle.direction) {
        case 0: turtle.y--; break; // North
        case 1: turtle.x++; break; // East
        case 2: turtle.y++; break; // South
        case 3: turtle.x--; break; // West
      }

      // Keep within bounds
      turtle.x = Math.max(0, Math.min(turtle.canvas.width - 1, turtle.x));
      turtle.y = Math.max(0, Math.min(turtle.canvas.height - 1, turtle.y));

      if (turtle.penDown) {
        turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
      }

    }
    console.log(`🐢 Moved ${this.steps} steps from (${startX},${startY}) to (${turtle.x},${turtle.y}) facing ${turtle.getDirectionName()}`);
  }
}

class TurnCommand extends TurtleCommand {
  constructor(config) {
    super('turn');
    this.direction = config.direction;
  }

  execute(turtle) {
    const oldDirection = turtle.getDirectionName();
    if (this.direction === 'right') {
      turtle.direction = (turtle.direction + 1) % 4;
    } else if (this.direction === 'left') {
      turtle.direction = (turtle.direction + 3) % 4;
    }
    console.log(`🐢 Turned ${this.direction}: ${oldDirection} → ${turtle.getDirectionName()}`);
  }
}

class SetCharCommand extends TurtleCommand {
  constructor(config) {
    super('setChar');
    this.char = config.char || '*';
  }

  execute(turtle) {
    const oldChar = turtle.currentChar;
    turtle.currentChar = this.char;
    console.log(`🐢 Changed character: '${oldChar}' → '${this.char}'`);
  }
}

class JumpCommand extends TurtleCommand {
  constructor(config) {
    super('jump');
    this.x = config.x || 0;
    this.y = config.y || 0;
  }

  execute(turtle) {
    const oldX = turtle.x;
    const oldY = turtle.y;
    turtle.x = Math.max(0, Math.min(turtle.canvas.width - 1, this.x));
    turtle.y = Math.max(0, Math.min(turtle.canvas.height - 1, this.y));

    if (turtle.penDown) {
      turtle.canvas.setChar(turtle.x, turtle.y, turtle.currentChar);
    }

    console.log(`🐢 Jumped from (${oldX},${oldY}) to (${turtle.x},${turtle.y})`);
  }
}

class FaceCommand extends TurtleCommand {
  constructor(config) {
    super('face');
    this.direction = config.direction;
  }

  execute(turtle) {
    const directions = { north: 0, east: 1, south: 2, west: 3 };
    const oldDirection = turtle.getDirectionName();
    if (directions[this.direction] !== undefined) {
      turtle.direction = directions[this.direction];
      console.log(`🐢 Turned to face ${this.direction} (was facing ${oldDirection})`);
    }
  }
}

// Command factory
class TurtleCommandFactory {
  static create(config) {
    switch (config.type) {
      case 'penDown': return new PenDownCommand(config);
      case 'penUp': return new PenUpCommand(config);
      case 'move': return new MoveCommand(config);
      case 'turn': return new TurnCommand(config);
      case 'setChar': return new SetCharCommand(config);
      case 'jump': return new JumpCommand(config);
      case 'face': return new FaceCommand(config);
      default:
        throw new Error(`Unknown turtle command type: ${config.type}`);
    }
  }
}

// Canvas class
class ASCIICanvas {
  static moduleInfo = {
    name: 'Canvas',
    configurables: [
      {field: 'width', type: 'number', default: 60, description: 'canvas width'},
      {field: 'height', type: 'number', default: 25, description: 'canvas height'}
    ]
  }

  constructor() {
    this.width = 60;
    this.height = 25;
    this.clear();
  }

  init(config) {
    this.width = config.width;
    this.height = config.height;
    this.clear();
  }

  setChar(x, y, char) {
    if (x >= 0 && x < this.width && y >= 0 && y < this.height) {
      this.grid[y][x] = char;
    }
  }

  clear() {
    this.grid = Array(this.height).fill().map(() => Array(this.width).fill(' '));
  }

  render() {
    const border = '═'.repeat(this.width);
    const lines = [`╔${border}╗`];

    this.grid.forEach(row => {
      lines.push(`║${row.join('')}║`);
    });

    lines.push(`╚${border}╝`);
    return lines.join('\n');
  }

  renderWithStats(turtle) {
    const canvas = this.render();
    const stats = [
      `Position: (${turtle.x}, ${turtle.y})`,
      `Direction: ${turtle.getDirectionName()}`,
      `Pen: ${turtle.penDown ? 'Down' : 'Up'}`,
      `Character: '${turtle.currentChar}'`
    ];

    return `${canvas}\n\n📊 Turtle Status: ${stats.join(' | ')}`;
  }
}

// Turtle module
//
// The array of TurtleCommands is configurable, but hidden from the command line help
// as that isn't a friendly way to specify it.  Instead, we'll focus on using config
// files to hold turtle "programs".
//
class Turtle {
  static moduleInfo = {
    name: 'turtle',
    configurables: [
      {field: 'canvas', type: 'Canvas', description: 'canvas to draw on', internal: true},
      {field: 'commands', type: '[TurtleCommand]', description: 'commands to execute', required: true, hidden: true},
      {field: 'frameInterval', type: 'number', default: 100, description: 'time between frames (ms)', advanced: true, validator: {$range: {min:1, max:1000}}}
    ]
  }

  constructor() {
    this.x = 0;
    this.y = 0;
    this.canvas = null;
    this.commands = [];
  }

  getDirectionName() {
    const names = ['North', 'East', 'South', 'West'];
    return names[this.direction];
  }

  start() {
    this.x = Math.floor(this.canvas.width / 2);
    this.y = Math.floor(this.canvas.height / 2);
    this.direction = 0; // 0=North, 1=East, 2=South, 3=West
    this.penDown = false;
    this.currentChar = '*';
  }

  async main() {
    console.log('🚀 Starting ASCII Turtle Graphics...\n');

    console.log(`📋 Initial state:`);
    console.log(`   Canvas: ${this.canvas.width}×${this.canvas.height}`);
    console.log(`   Turtle at (${this.x}, ${this.y}) facing ${this.getDirectionName()}\n`);

    console.log(`⚡ Executing ${this.commands.length} commands:\n`);

    // Execute all commands with step-by-step logging

    for (let i = 0; i < this.commands.length; i++) {
      const command = this.commands[i];
      console.clear(); // Clear screen
      console.log(`Step ${i + 1}/${this.commands.length}:`);
      command.execute(this);
      console.log(this.canvas.renderWithStats(this));

      if (i < this.commands.length - 1) {
        await new Promise(resolve => setTimeout(resolve, this.frameInterval));
      }
    }
    console.clear();
    console.log('🎨 Final Result:\n');
    console.log(this.canvas.renderWithStats(this));
    console.log('\n✨ Execution complete!\n');
  }

}



try {
  const configurator = new Configurator({dumpEnabled: true, configEnabled: true, configDescription: 'load turtle program from config file'})

  configurator.types.defineType('TurtleCommand',
    value => TurtleCommandFactory.create(value)
  );

  const moduleManager = new ModuleManager({configurator});

  await moduleManager
    .register(ASCIICanvas)
    .register(Turtle)
    .run({
      argv: ['--config=examples/turtle-commands/maze.json'],
      overrides: { turtle: { frameInterval: 1 } } // to speed up unit tests
    });
}
catch (error) {
  console.error(`${error.name}: ${error.message}`);
  process.exit(1);
}
