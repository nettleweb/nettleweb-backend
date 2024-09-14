import Null from "./Null.js";
export default class AsyncLock extends Null {
    #v0 = false;
    #g0 = [];
    get locked() {
        return this.#v0;
    }
    then(p0) {
        if (typeof p0 === "function") {
            if (this.#v0)
                this.#g0.push(p0);
            else
                p0();
        }
    }
    lock() {
        this.#v0 = true;
    }
    unlock() {
        const cbs = this.#g0;
        for (const cb of cbs)
            cb();
        cbs.length = 0;
        this.#v0 = false;
    }
}
;
