export class Circle {
    private rad = 1;

    constructor(rad: number) {
        this.rad = rad;
    }

    getPointAt(t: number) {
        return [Math.cos(t * Math.PI * 2) * this.rad, Math.sin(t * Math.PI * 2) * this.rad, 0];
    }


    getDerivative(t: number, level: number) {
        switch (level) {
            case 1:
                return [-Math.sin(t * Math.PI * 2) * this.rad, Math.cos(t * Math.PI * 2) * this.rad, 0];
            case 2:
                return [-Math.cos(t * Math.PI * 2) * this.rad,-Math.sin(t * Math.PI * 2) * this.rad, 0];
        }
    }
}