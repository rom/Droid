// Droid classes. Every robot on the station belongs to one class; taking a
// robot over puts the player into its body, with its armour, speed, weapon
// and hacking charges. The class code is hex: the first digit is the tier.
//
// The ids must match internal/server/api.go (Droids); a Go test checks it.

import { N_ } from './i18n.js';

export const WEAPONS = {
  none:    { name: N_('Contact only'), dmg: 0, cd: 1, speed: 0, count: 0 },
  zap:     { name: N_('Zapper'), dmg: 7, cd: 0.34, speed: 13, count: 1, size: 0.12, color: '#9ff8ff' },
  laser:   { name: N_('Laser'), dmg: 10, cd: 0.36, speed: 15, count: 1, size: 0.12, color: '#ff6464' },
  twin:    { name: N_('Twin laser'), dmg: 8, cd: 0.32, speed: 15, count: 2, gap: 0.22, size: 0.11, color: '#ffa040' },
  burst:   { name: N_('Burst cannon'), dmg: 8, cd: 0.8, speed: 16, count: 1, burst: 3, burstGap: 0.07, size: 0.12, color: '#ffe060' },
  spread:  { name: N_('Scatter gun'), dmg: 7, cd: 0.55, speed: 13, count: 3, arc: 0.2, size: 0.12, color: '#c070ff' },
  plasma:  { name: N_('Plasma lobber'), dmg: 24, cd: 0.85, speed: 8.5, count: 1, size: 0.26, color: '#60ff9a', splash: 0.9 },
  rail:    { name: N_('Rail driver'), dmg: 32, cd: 1.15, speed: 26, count: 1, size: 0.1, color: '#ffffff', pierce: true },
  pulse:   { name: N_('Pulse repeater'), dmg: 9, cd: 0.16, speed: 17, count: 1, size: 0.1, color: '#ff5ad0' },
};

// shape: dome | spider | tri | hex | tank | orb | quad | crown
// behave: wander | charger | guard | hunter | sniper | swarm
export const DROIDS = [
  { id: 'ghost', code: '0x00', name: N_('Ghost'), tier: 0, hp: 60, speed: 4.3, armor: 0, weapon: 'zap', charges: 4, contact: 0,
    shape: 'orb', color: '#e8fbff', accent: '#3df2ff', size: 0.36, behave: 'player',
    desc: 'You. A stripped-down intrusion unit: a mind with a thin shell. Link with other robots to use their bodies.' },
  { id: 'ping', code: '0x11', name: N_('Ping'), tier: 1, hp: 26, speed: 3.0, armor: 0, weapon: 'none', charges: 2, contact: 4,
    shape: 'orb', color: '#9aa7b8', accent: '#7cf0ff', size: 0.3, behave: 'wander',
    desc: 'Inventory drone. Floats from shelf to shelf counting things nobody needs.' },
  { id: 'crawler', code: '0x14', name: N_('Crawler'), tier: 1, hp: 34, speed: 3.6, armor: 0, weapon: 'none', charges: 2, contact: 9,
    shape: 'spider', color: '#8a8f6a', accent: '#d8ff5a', size: 0.32, behave: 'charger',
    desc: 'Duct cleaner with six legs and a grudge. Rams intruders.' },
  { id: 'cron', code: '0x22', name: N_('Cron'), tier: 2, hp: 44, speed: 2.5, armor: 0, weapon: 'zap', charges: 3, contact: 4,
    shape: 'dome', color: '#6f86a8', accent: '#ffd25a', size: 0.36, behave: 'wander',
    desc: 'Scheduled maintenance unit. Shoots on a timer, rarely at the right thing.' },
  { id: 'packet', code: '0x27', name: N_('Packet'), tier: 2, hp: 36, speed: 4.8, armor: 0, weapon: 'none', charges: 3, contact: 11,
    shape: 'tri', color: '#b07a4a', accent: '#ffa25a', size: 0.3, behave: 'charger',
    desc: 'Courier. Fast, light and happy to deliver itself into your face.' },
  { id: 'socket', code: '0x31', name: N_('Socket'), tier: 3, hp: 60, speed: 2.8, armor: 0.05, weapon: 'laser', charges: 3, contact: 5,
    shape: 'dome', color: '#4f6f9a', accent: '#5affc8', size: 0.38, behave: 'guard',
    desc: 'Door guard. Listens on one spot and answers every connection with a laser.' },
  { id: 'proxy', code: '0x36', name: N_('Proxy'), tier: 3, hp: 56, speed: 3.3, armor: 0.1, weapon: 'laser', charges: 4, contact: 5,
    shape: 'hex', color: '#5a5f8f', accent: '#b48aff', size: 0.37, behave: 'hunter',
    desc: 'Security relay. Forwards every alarm and follows it up in person.' },
  { id: 'daemon', code: '0x43', name: N_('Daemon'), tier: 4, hp: 82, speed: 3.0, armor: 0.1, weapon: 'twin', charges: 4, contact: 6,
    shape: 'dome', color: '#7a3f4f', accent: '#ff5a6a', size: 0.4, behave: 'hunter',
    desc: 'Background security process. Never sleeps, never forgets an intruder.' },
  { id: 'spooler', code: '0x48', name: N_('Spooler'), tier: 4, hp: 125, speed: 2.0, armor: 0.2, weapon: 'plasma', charges: 4, contact: 8,
    shape: 'tank', color: '#5f6a4a', accent: '#9aff5a', size: 0.44, behave: 'guard',
    desc: 'Heavy loader on treads. Queues plasma and prints it at you.' },
  { id: 'kernel', code: '0x52', name: N_('Kernel'), tier: 5, hp: 100, speed: 3.1, armor: 0.12, weapon: 'burst', charges: 5, contact: 7,
    shape: 'hex', color: '#3f5f7f', accent: '#5ad8ff', size: 0.4, behave: 'hunter',
    desc: 'Command unit with ring-zero privileges and a burst cannon to match.' },
  { id: 'sentinel', code: '0x5c', name: N_('Sentinel'), tier: 5, hp: 110, speed: 2.4, armor: 0.15, weapon: 'rail', charges: 5, contact: 6,
    shape: 'quad', color: '#4a4a5f', accent: '#ffffff', size: 0.4, behave: 'sniper',
    desc: 'Long-range watcher. Keeps its distance and its rail driver charged.' },
  { id: 'hypervisor', code: '0x63', name: N_('Hypervisor'), tier: 6, hp: 135, speed: 3.2, armor: 0.15, weapon: 'spread', charges: 5, contact: 8,
    shape: 'crown', color: '#5f3f7f', accent: '#ff7af0', size: 0.42, behave: 'hunter',
    desc: 'Supervises lesser machines. Sprays scatter shot like it owns the deck.' },
  { id: 'firewall', code: '0x6f', name: N_('Firewall'), tier: 6, hp: 185, speed: 2.0, armor: 0.3, weapon: 'spread', charges: 6, contact: 10,
    shape: 'tank', color: '#7f4a2a', accent: '#ff8a3a', size: 0.46, behave: 'guard',
    desc: 'A wall that walks. Thick plating, short temper.' },
  { id: 'rootkit', code: '0x71', name: N_('Rootkit'), tier: 7, hp: 120, speed: 3.9, armor: 0.1, weapon: 'twin', charges: 6, contact: 8,
    shape: 'tri', color: '#2a2f3a', accent: '#7affd0', size: 0.38, behave: 'hunter', stealth: true,
    desc: 'Stealth unit. Flickers out of sight between strikes.' },
  { id: 'botnet', code: '0x7b', name: N_('Botnet'), tier: 7, hp: 140, speed: 3.4, armor: 0.12, weapon: 'burst', charges: 6, contact: 8,
    shape: 'spider', color: '#4f2a4a', accent: '#ff5ab0', size: 0.42, behave: 'swarm',
    desc: 'Coordinated hunter. Calls its friends before it opens fire.' },
  { id: 'overclock', code: '0x8a', name: N_('Overclock'), tier: 8, hp: 150, speed: 5.0, armor: 0.12, weapon: 'pulse', charges: 7, contact: 10,
    shape: 'quad', color: '#7f2a2a', accent: '#ffd040', size: 0.4, behave: 'hunter',
    desc: 'Combat frame running far beyond spec. Fast, hot and very loud.' },
  { id: 'zeroday', code: '0x9f', name: N_('Zero-Day'), tier: 9, hp: 210, speed: 3.6, armor: 0.25, weapon: 'plasma', charges: 8, contact: 12,
    shape: 'crown', color: '#1f1f2a', accent: '#ff3d3d', size: 0.46, behave: 'hunter',
    desc: 'Elite enforcer with no known weakness. Yet.' },
  { id: 'warden', code: '0xA0', name: N_('The Warden'), tier: 10, hp: 1100, speed: 1.6, armor: 0.25, weapon: 'laser', charges: 7, contact: 16,
    shape: 'boss', color: '#5a6a7f', accent: '#ffb000', size: 1.05, behave: 'boss', boss: 1, wins: 1,
    desc: 'Keeper of the maintenance decks. Its firewall must fall before you can link.' },
  { id: 'overseer', code: '0xB0', name: N_('The Overseer'), tier: 11, hp: 1600, speed: 1.9, armor: 0.3, weapon: 'spread', charges: 8, contact: 18,
    shape: 'boss', color: '#6a3f3f', accent: '#ff5a3a', size: 1.15, behave: 'boss', boss: 2, wins: 2,
    desc: 'Reactor supervisor wrapped in heat shielding. Two firewall layers.' },
  { id: 'archon', code: '0xC0', name: N_('The Archon'), tier: 12, hp: 2200, speed: 2.1, armor: 0.32, weapon: 'burst', charges: 9, contact: 20,
    shape: 'boss', color: '#3f4f7f', accent: '#5a8aff', size: 1.2, behave: 'boss', boss: 3, wins: 2,
    desc: 'Lord of the server farm. Commands drones and rewrites its own defences.' },
  { id: 'mainframe', code: '0xFF', name: N_('The Mainframe'), tier: 15, hp: 3400, speed: 1.4, armor: 0.35, weapon: 'plasma', charges: 10, contact: 24,
    shape: 'mega', color: '#2a1f3f', accent: '#ff3df2', size: 1.6, behave: 'boss', boss: 4, wins: 3,
    desc: 'The station itself, given a body. Three firewall layers stand between you and root.' },
];

export const DROID = Object.fromEntries(DROIDS.map((d) => [d.id, d]));
export const ENEMY_CLASSES = DROIDS.filter((d) => d.tier >= 1 && d.tier <= 9);
export const BOSSES = DROIDS.filter((d) => d.boss);
export const weaponOf = (d) => WEAPONS[d.weapon === 'none' ? 'zap' : d.weapon];
