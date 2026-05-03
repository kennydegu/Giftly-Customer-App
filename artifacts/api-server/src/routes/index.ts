import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import restaurantsRouter from "./restaurants";
import giftsRouter from "./gifts";
import groupGiftsRouter from "./group-gifts";
import paymentsRouter from "./payments";
import paymentMethodsRouter from "./payment-methods";
import usersRouter from "./users";
import merchantRouter from "./merchant";
import adminRouter from "./admin";
import pushRouter from "./push";
import notificationPreferencesRouter from "./notification-preferences";
import recommendationsRouter from "./recommendations";
import occasionsRouter from "./occasions";
import workersRouter from "./workers";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(restaurantsRouter);
router.use(giftsRouter);
router.use(groupGiftsRouter);
router.use(paymentsRouter);
router.use(paymentMethodsRouter);
router.use(usersRouter);
router.use(merchantRouter);
router.use(adminRouter);
router.use(pushRouter);
router.use(notificationPreferencesRouter);
router.use(recommendationsRouter);
router.use(occasionsRouter);
router.use(workersRouter);

export default router;
