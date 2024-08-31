interface Null { }
interface NullConstructor {
	(): Null;
	new(): Null;
	readonly prototype: Null;
}

const Null: NullConstructor = function __struct__(this: unknown) {
	for (let proto = Object.getPrototypeOf(this); proto != null; proto = Object.getPrototypeOf(proto)) {
		try {
			delete proto.constructor;
		} catch (err) { }
	}
} as any;

export const NullProto = Object.freeze(Object.create(null));
Object.setPrototypeOf(Null, null);
Object.defineProperty(Null, "prototype", {
	value: NullProto,
	writable: false,
	enumerable: false,
	configurable: false
});
export default Object.freeze(Null);