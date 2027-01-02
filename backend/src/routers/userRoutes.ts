import { Router } from 'express';
import { UserController } from '../controllers/userController';
import { UserService } from '../services/userService';
import { UserRepository } from '../repos/userRepository';
import type { Knex } from 'knex';
import { UnitOfWork } from '../config/db';
import { requireRole } from '../middleware/auth';

export function createUserRouter(db: Knex): Router {
  const router = Router();
  const controller = new UserController(new UserService(new UnitOfWork(db)));

  // Names, e-mail and AD ids: admin only
  router.get('/all', requireRole('admin'), controller.getAllUsers);

  return router;
}
