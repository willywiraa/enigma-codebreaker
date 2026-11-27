// Devvit server entry: the game's API plus the routes Reddit calls internally.
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { Hono } from 'hono';
import { makeApi } from './api';
import { devvitEnv } from './devvit-env';
import { internal } from './internal';

const app = new Hono();
app.route('/api', makeApi(devvitEnv));
app.route('/internal', internal);

serve({ fetch: app.fetch, createServer, port: getServerPort() });
