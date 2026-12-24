import tkinter

clicks = 0


def click():
    global clicks
    clicks += 1
    button.config(text=f"Clicks: {clicks}")


root = tkinter.Tk()
root.title("sample-desktop")
root.geometry("400x200+100+100")
button = tkinter.Button(root, text="Clicks: 0", command=click)
button.pack(expand=True)
root.mainloop()
