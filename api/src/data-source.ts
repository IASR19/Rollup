import 'reflect-metadata';

import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';

import { createBaseDbOptions } from './config/database.config';

dotenv.config();

export default new DataSource(createBaseDbOptions((key) => process.env[key]));
