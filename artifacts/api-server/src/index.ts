import { prepareDatabase } from "./db-move";

// Baza de date se alege (și, o singură dată, se mută) înainte ca restul botului să o deschidă.
void prepareDatabase().then(() => import("./server"));
