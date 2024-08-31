const Null = function __struct__() {
    for (let proto = Object.getPrototypeOf(this); proto != null; proto = Object.getPrototypeOf(proto)) {
        try {
            delete proto.constructor;
        }
        catch (err) { }
    }
};
export const NullProto = Object.freeze(Object.create(null));
Object.setPrototypeOf(Null, null);
Object.defineProperty(Null, "prototype", {
    value: NullProto,
    writable: false,
    enumerable: false,
    configurable: false
});
export default Object.freeze(Null);
