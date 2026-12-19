const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder().setName('scan').setDescription('Your personal Torn deal scan (Prime)')
  .setDMPermission(false)
  .addStringOption((o) => o.setName('action').setDescription('What to do (default: open your scan channel)')
    .addChoices({ name: 'Open my scan channel', value: 'open' }, { name: 'Status', value: 'status' },
      { name: 'Stop and close my channel', value: 'stop' }, { name: 'Remove my stored API key', value: 'remove-key' }));

module.exports = { data };
