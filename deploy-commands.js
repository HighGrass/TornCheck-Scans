require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { data } = require('./src/commands');
new REST().setToken(process.env.DISCORD_TOKEN)
  .put(Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID), { body: [data.toJSON()] })
  .then(() => console.log('Commands registered.')).catch(console.error);
